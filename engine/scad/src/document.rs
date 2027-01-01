//! Editing and saving a project as the Python app would, on its `model.json`
//! (`core/document.py`, `core/graph.py`, `core/changes.py`, `core/history.py`,
//! `core/project.py`). A step added here is a real feature of that model: the
//! Python app reopens the file, finds its cached result current, rebuilds it if
//! asked, and can undo it.

mod clipboard;
mod delete;
mod project_import;
mod sketch_edit;

pub use clipboard::Copied;
pub use delete::{Choice, Consequences, DeletePlan, Dependents, Removal};
pub use project_import::parts;

use crate::project::CACHE_VERSION;
use crate::signatures::signatures;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Cursor, Read, Write};
use std::sync::Arc;

pub struct ImportedPart {
    pub name: String,
    pub asset: Vec<u8>,
    pub placed: Vec<u8>,
    pub note: String,
}

#[derive(Debug, PartialEq)]
pub struct StepSummary {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub state: String,
    pub message: Option<String>,
    pub missing_input: Option<MissingInput>,
    /// A Combine's other lost tools: a repair replaces them all at once, or the step cannot rebuild.
    pub more_missing: Vec<MissingInput>,
    pub face_settings: Option<HashMap<String, String>>,
    pub shape_settings: Option<HashMap<String, String>>,
    pub matching_thread: Option<HashMap<String, String>>,
    pub construction_plane: Option<HashMap<String, Vec<f64>>>,
    /// A construction plane's, axis's or point's own point, to snap to.
    pub reference_point: Option<Vec<f64>>,
    /// A construction axis's direction.
    pub reference_axis: Option<Vec<f64>>,
}

#[derive(Debug, PartialEq)]
pub struct MissingInput {
    pub name: String,
    pub object_id: String,
    pub face: bool,
}

/// The parts of `model.json` that are the document (`Document.to_dict`); the rest
/// (format, history, cache, geometry, diagnostics) is what saving adds.
const DOCUMENT_KEYS: &[&str] = &[
    "title",
    "counters",
    "retired_ids",
    "parameters",
    "features",
    "bodies",
    "groups",
    "metadata",
    "assets",
];
/// `changes.COLLECTIONS`: lists patched entity by entity, keyed by this field.
const COLLECTIONS: &[(&str, &str)] = &[
    ("features", "id"),
    ("bodies", "id"),
    ("groups", "id"),
    ("parameters", "name"),
];

/// `model.json`'s `history`, kept out of the payload: a recorded step never changes, so a
/// copy of the model shares the steps instead of copying megabytes of patches.
#[derive(Clone, Default)]
struct History {
    /// The history as read, less the undo and redo lists that are lists (a damaged one stays here).
    rest: Value,
    undo: Option<Vec<Arc<Value>>>,
    redo: Option<Vec<Arc<Value>>>,
}

impl History {
    fn read(value: Option<Value>) -> Self {
        let mut history = Self {
            rest: value.unwrap_or(Value::Null),
            ..Self::default()
        };
        if let Some(map) = history.rest.as_object_mut() {
            for (name, stack) in [("undo", &mut history.undo), ("redo", &mut history.redo)] {
                if map.get(name).is_some_and(Value::is_array)
                    && let Some(Value::Array(items)) = map.shift_remove(name)
                {
                    *stack = Some(items.into_iter().map(Arc::new).collect());
                }
            }
        }
        history
    }

    /// The `history` to save, or none when the project never had one.
    fn value(&self) -> Option<Value> {
        if self.rest.is_null() && self.undo.is_none() && self.redo.is_none() {
            return None;
        }
        let mut value = self.rest.clone();
        if value.is_null() {
            value = json!({});
        }
        if let Some(map) = value.as_object_mut() {
            for (name, stack) in [("undo", &self.undo), ("redo", &self.redo)] {
                if let Some(stack) = stack {
                    map.insert(
                        name.into(),
                        Value::Array(stack.iter().map(|e| (**e).clone()).collect()),
                    );
                }
            }
        }
        Some(value)
    }

    fn stack(&self, name: &str) -> Option<&Vec<Arc<Value>>> {
        if name == "undo" {
            self.undo.as_ref()
        } else {
            self.redo.as_ref()
        }
    }

    /// A list to add to: made if the history has none, refused if what it has is damaged.
    fn stack_mut(&mut self, name: &str) -> Result<&mut Vec<Arc<Value>>, String> {
        let unreadable = || "This project's history could not be read.".to_string();
        if self.rest.is_null() {
            self.rest = json!({});
        }
        let rest = self.rest.as_object().ok_or_else(unreadable)?;
        let stack = if name == "undo" {
            &mut self.undo
        } else {
            &mut self.redo
        };
        if stack.is_none() && rest.contains_key(name) {
            return Err(unreadable());
        }
        Ok(stack.get_or_insert_with(Vec::new))
    }

    /// Whether `name` could take a step: a list, or nothing yet.
    fn writable(&self, name: &str) -> bool {
        self.stack(name).is_some() || self.rest.get(name).is_none()
    }
}

/// A new step's result: its B-rep, or a blob this model holds and where it now stands.
pub(crate) enum Made {
    Brep(Vec<u8>),
    Placed { sha: String, location: Vec<f64> },
}

/// A saved project being edited: its `model.json` and the geometry blobs it gained.
#[derive(Clone)]
pub struct Model {
    /// `model.json`, less its `history`.
    pub payload: Value,
    /// New `geometry/<sha>.brep` entries, by sha.
    pub blobs: BTreeMap<String, Arc<[u8]>>,
    new_assets: BTreeSet<String>,
    history: History,
}

/// The longest a part's or group's name can be.
pub const MOST_NAME: usize = 64;

/// A part's name where `value` (a step, a list of steps, the parts list) uses it: not the free text of a step (a Text
/// step's words), only the places a name is kept.
fn rename_in(payload: &mut Value, old: &str, new: &str) {
    fn swap(value: &mut Value, old: &str, new: &str) {
        if value.as_str() == Some(old) {
            *value = json!(new);
        }
    }
    fn swap_all(list: &mut Value, old: &str, new: &str) {
        for each in list.as_array_mut().into_iter().flatten() {
            swap(each, old, new);
        }
    }
    fn rekey(map: &mut Value, old: &str, new: &str) {
        if let Some(map) = map.as_object_mut()
            && let Some(value) = map.shift_remove(old)
        {
            map.insert(new.to_owned(), value);
        }
    }
    /// What a step's inputs keep a name in: a body's alias, a face's body, and the lists of names.
    fn inputs(value: &mut Value, old: &str, new: &str) {
        match value {
            Value::Object(map) => {
                for (key, inner) in map.iter_mut() {
                    match key.as_str() {
                        "__body__" => swap(inner, old, new),
                        "names" | "bodies" | "moving" | "tools" if inner.is_array() => {
                            swap_all(inner, old, new)
                        }
                        _ => {}
                    }
                    inputs(inner, old, new);
                }
            }
            Value::Array(list) => list.iter_mut().for_each(|inner| inputs(inner, old, new)),
            _ => {}
        }
    }
    /// A face's or edge's reference: `{ "__ref__": { "body": ... } }`.
    fn references(value: &mut Value, old: &str, new: &str) {
        match value {
            Value::Object(map) => {
                if let Some(reference) = map.get_mut("__ref__")
                    && let Some(body) = reference.get_mut("body")
                {
                    swap(body, old, new);
                }
                map.values_mut()
                    .for_each(|inner| references(inner, old, new));
            }
            Value::Array(list) => list
                .iter_mut()
                .for_each(|inner| references(inner, old, new)),
            _ => {}
        }
    }
    let taken: HashSet<String> = payload["features"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|feature| feature["name"].as_str().map(String::from))
        .collect();
    for feature in payload["features"].as_array_mut().into_iter().flatten() {
        swap_all(&mut feature["outputs"], old, new);
        swap_all(&mut feature["dropped"], old, new);
        rekey(&mut feature["output_ids"], old, new);
        rekey(&mut feature["bindings"], old, new);
        inputs(&mut feature["inputs"], old, new);
        references(&mut feature["inputs"], old, new);
        // A step called as its part was keeps reading as it does.
        if feature["name"] == old && !taken.contains(new) {
            feature["name"] = json!(new);
        }
    }
    for body in payload["bodies"].as_array_mut().into_iter().flatten() {
        swap(&mut body["name"], old, new);
    }
    for group in payload["groups"].as_array_mut().into_iter().flatten() {
        swap(&mut group["name"], old, new);
        swap_all(&mut group["members"], old, new);
    }
}

/// The least opaque a part can be: below this it can't be seen to pick.
pub const MOST_SEE_THROUGH: f64 = 0.05;

/// One part's look, as the file keeps it.
#[derive(Debug, Clone, PartialEq)]
pub struct Appearance {
    pub name: String,
    pub color: Option<String>,
    pub opacity: Option<f64>,
}

/// A colour as `#rrggbb` in lower case, from `#rgb` or `#rrggbb` in either case; none for anything else.
pub fn clean_colour(text: &str) -> Option<String> {
    let digits = text.trim().strip_prefix('#')?;
    if !digits.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    match digits.len() {
        3 => Some(format!(
            "#{}",
            digits
                .chars()
                .flat_map(|c| [c, c])
                .collect::<String>()
                .to_lowercase()
        )),
        6 => Some(format!("#{}", digits.to_lowercase())),
        _ => None,
    }
}

impl Model {
    pub fn new(mut payload: Value) -> Self {
        let history = History::read(
            payload
                .as_object_mut()
                .and_then(|p| p.shift_remove("history")),
        );
        Self {
            payload,
            history,
            blobs: BTreeMap::new(),
            new_assets: BTreeSet::new(),
        }
    }

    /// A project opened for editing. A format 1 file's bodies are its steps'
    /// results, adopted as the Python app's `Rebuilder.adopt_baseline` does when
    /// every body was read, so that saving gives each its cached geometry.
    pub fn open(project: &crate::project::Project) -> Self {
        let mut model = Self::new(project.model.clone());
        if project
            .model
            .get("format")
            .and_then(Value::as_i64)
            .unwrap_or(1)
            >= 2
        {
            model.blobs.extend(
                project
                    .recovered_blobs
                    .iter()
                    .map(|(sha, bytes)| (sha.clone(), Arc::from(bytes.as_slice()))),
            );
            return model;
        }
        let latest = model.latest();
        let signatures = model.adopt_baseline(&project.bodies).unwrap_or_default();
        let mut geometry = Map::new();
        for body in &project.bodies {
            let (Some(brep), Some((feature, object))) = (&body.brep, latest.get(&body.name)) else {
                continue;
            };
            let sha = format!("{:x}", Sha256::digest(brep));
            let signature = signatures.get(feature);
            geometry.insert(
                object.clone(),
                json!({ "sha256": sha, "feature_id": feature,
                "signature": signature, "current": signature.is_some() }),
            );
            model.blobs.insert(sha, Arc::from(brep.as_slice()));
        }
        let payload = model.payload.as_object_mut().unwrap();
        // Saved results only where the bodies were adopted, as the Python app's load.
        payload
            .entry("cache")
            .or_insert_with(|| json!({ "version": CACHE_VERSION, "entries": {} }));
        let diagnostics: Map<String, Value> = payload
            .get("features")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|f| {
                Some((
                    f["id"].as_str()?.to_string(),
                    json!({ "state": "ok", "message": "" }),
                ))
            })
            .collect();
        payload.insert("geometry".into(), Value::Object(geometry));
        payload.insert("diagnostics".into(), Value::Object(diagnostics));
        model
    }

    /// `Document.to_dict()`.
    pub fn document(&self) -> Value {
        let map: Map<String, Value> = DOCUMENT_KEYS
            .iter()
            .filter_map(|k| Some((k.to_string(), self.payload.get(*k)?.clone())))
            .collect();
        Value::Object(map)
    }

    fn list(&self, key: &str) -> Vec<Value> {
        self.payload
            .get(key)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    }

    /// `Document.unique_name`: a display name that never recycles a retired suffix.
    fn unique_name(&mut self, base: &str) -> String {
        let taken: HashSet<&str> = ["features", "bodies", "groups"]
            .iter()
            .filter_map(|key| self.payload.get(*key)?.as_array())
            .flatten()
            .filter_map(|v| v.get("name")?.as_str())
            .collect();
        let counter = self.payload["counters"].get(base).and_then(Value::as_i64);
        let mut suffix = counter.unwrap_or(1);
        let candidate = loop {
            let candidate = if suffix == 1 {
                base.to_string()
            } else {
                format!("{base}{suffix}")
            };
            suffix += 1;
            if !taken.contains(candidate.as_str()) {
                break candidate;
            }
        };
        let counters = self
            .payload
            .as_object_mut()
            .unwrap()
            .entry("counters")
            .or_insert_with(|| json!({}));
        counters[base] = json!(suffix);
        candidate
    }

    /// The step that last wrote `body`, and its object ID, when the body can be changed. A body whose
    /// step failed, or waits on a repair upstream, keeps its last valid model whenever it is rebuilt
    /// (as in SimpleCAD 0.4), so a change made on top of it would show now and be lost on Redo after
    /// reopening.
    pub fn editable(&self, body: &str) -> Result<(String, String), String> {
        let (producer, object) = self
            .latest()
            .remove(body)
            .ok_or_else(|| format!("No step writes the body \"{body}\"."))?;
        if let Some(step) = self.blocker_of(&producer) {
            let name = self
                .list("features")
                .iter()
                .find(|f| f["id"] == step.as_str())
                .and_then(|f| f["name"].as_str().map(String::from))
                .unwrap_or_default();
            return Err(format!(
                "\"{body}\" can't change until {name}, marked in History, is kept as it is or repaired."
            ));
        }
        Ok((producer, object))
    }

    /// The steps that cannot rebuild as saved: those marked failed or waiting on a repair, and those
    /// bound to no step or to one that no longer exists (a deleted input, as Spondge Holder's Combine5
    /// and its Cylinder2). A file opened from its saved results shows them as they were, but the first
    /// rebuild keeps their last valid model, and every step downstream of one's.
    fn lost_steps(&self, order: &[Value]) -> Vec<String> {
        let ids: HashSet<&str> = order.iter().filter_map(|f| f["id"].as_str()).collect();
        order
            .iter()
            .filter(|step| {
                let id = step["id"].as_str().unwrap_or_default();
                matches!(
                    self.payload["diagnostics"][id]["state"].as_str(),
                    Some("failed" | "needs_attention")
                ) || lost_binding(step, &ids)
            })
            .filter_map(|step| step["id"].as_str().map(String::from))
            .collect()
    }

    /// The model's steps in order, borrowed.
    fn order(&self) -> &[Value] {
        self.payload["features"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
    }

    /// For each step that is lost or downstream of one, the earliest lost step it is or depends on: the one
    /// to keep or repair before it can change. One pass in order, as `dependents` walks.
    fn blockers(&self) -> HashMap<String, String> {
        let order = self.order();
        let lost: HashSet<String> = self.lost_steps(order).into_iter().collect();
        if lost.is_empty() {
            return HashMap::new();
        }
        let mut blocked: HashMap<String, (usize, String)> = HashMap::new();
        for (position, feature) in order.iter().enumerate() {
            let id = feature["id"].as_str().unwrap_or("");
            let own = lost.contains(id).then(|| (position, id.to_string()));
            let earliest = crate::signatures::upstream(feature, id)
                .iter()
                .filter_map(|u| blocked.get(u.as_str()).cloned())
                .chain(own)
                .min_by_key(|(at, _)| *at);
            if let Some(found) = earliest {
                blocked.insert(id.to_string(), found);
            }
        }
        blocked.into_iter().map(|(id, (_, by))| (id, by)).collect()
    }

    /// The earliest lost step `step` is, or depends on: the one to keep or repair before it can change.
    fn blocker_of(&self, step: &str) -> Option<String> {
        self.blockers().remove(step)
    }

    /// Each body's name, the step that last wrote it, and the step to keep or repair before it can change.
    pub fn body_steps(&self) -> Vec<(String, String, Option<String>)> {
        let blockers = self.blockers();
        self.latest()
            .into_iter()
            .map(|(name, (producer, _))| {
                let blocked = blockers.get(&producer).cloned();
                (name, producer, blocked)
            })
            .collect()
    }

    /// `DependencyGraph.latest`: the step and object that last wrote each body name.
    fn latest(&self) -> BTreeMap<String, (String, String)> {
        self.latest_before(usize::MAX)
    }

    /// Each body's producer and object ID as the steps before `position` leave them.
    fn latest_before(&self, position: usize) -> BTreeMap<String, (String, String)> {
        let mut latest: BTreeMap<&str, (&str, &str)> = BTreeMap::new();
        for feature in self.order().iter().take(position) {
            let id = feature.get("id").and_then(Value::as_str).unwrap_or("");
            for name in feature
                .get("outputs")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                if let Some(object) = feature
                    .get("output_ids")
                    .and_then(|o| o.get(name))
                    .and_then(Value::as_str)
                {
                    latest.insert(name, (id, object));
                }
            }
        }
        latest
            .into_iter()
            .map(|(name, (id, object))| (name.into(), (id.into(), object.into())))
            .collect()
    }

    /// `Rebuilder.adopt_baseline`: when every body was read and has a producer,
    /// each step whose outputs are all bodies gets them as its saved result
    /// (one already saved is kept). Returns the signatures, or `None` when not adopted.
    pub fn adopt_baseline(
        &mut self,
        bodies: &[crate::project::SavedBody],
    ) -> Option<BTreeMap<String, String>> {
        let latest = self.latest();
        if bodies.is_empty()
            || !bodies
                .iter()
                .all(|b| b.brep.is_some() && latest.contains_key(&b.name))
        {
            return None;
        }
        let signatures = signatures(&self.payload)?;
        let mut outputs: BTreeMap<String, Map<String, Value>> = BTreeMap::new();
        for body in bodies {
            let (Some(brep), Some((feature, object))) = (&body.brep, latest.get(&body.name)) else {
                continue;
            };
            if matches!(
                self.payload["diagnostics"][feature]["state"].as_str(),
                Some("failed" | "needs_attention")
            ) {
                continue;
            }
            let sha = format!("{:x}", Sha256::digest(brep));
            let output = match &body.location {
                Some(matrix) => {
                    json!({ "kind": "located", "sha256": sha, "location": matrix.to_vec() })
                }
                None => json!({ "kind": "brep", "sha256": sha }),
            };
            outputs
                .entry(feature.clone())
                .or_default()
                .insert(object.clone(), output);
            self.blobs.insert(sha, Arc::from(brep.as_slice()));
        }
        let features = self.list("features");
        let payload = self.payload.as_object_mut().unwrap();
        let cache = payload
            .entry("cache")
            .or_insert_with(|| json!({ "version": CACHE_VERSION, "entries": {} }));
        if !cache["entries"].is_object() {
            cache["entries"] = json!({});
        }
        let entries = cache["entries"].as_object_mut().unwrap();
        for feature in &features {
            let id = feature["id"].as_str().unwrap_or("");
            let (Some(signature), Some(found)) = (signatures.get(id), outputs.get(id)) else {
                continue;
            };
            // A partial multi-output result must not pass for the whole step.
            let dropped = &feature["dropped"];
            let wanted: Vec<&str> = feature["outputs"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|n| !dropped.as_array().is_some_and(|d| d.contains(n)))
                .filter_map(|n| feature["output_ids"].get(n.as_str()?)?.as_str())
                .collect();
            if wanted.len() == found.len()
                && wanted.iter().all(|o| found.contains_key(*o))
                && !entries.contains_key(signature)
            {
                entries.insert(signature.clone(), json!({ "feature_id": id, "outputs": found, "message": "", "version": CACHE_VERSION }));
            }
        }
        Some(signatures)
    }

    fn matching_thread(feature: &Value) -> Option<HashMap<String, String>> {
        let inputs = &feature["inputs"];
        if inputs["thread_modelled"] != true
            || !matches!(
                feature["type"].as_str(),
                Some("hole" | "thread" | "matching_bolt" | "matching_nut" | "matching_thread")
            )
        {
            return None;
        }
        let designation = inputs["designation"]
            .as_str()
            .filter(|value| !value.is_empty())?;
        let internal = inputs["thread_internal"].as_bool()?;
        let form = inputs["form"].as_str().unwrap_or("printed");
        let left_hand = inputs["left_hand"].as_bool().unwrap_or(false);
        let clearance = inputs["clearance"]
            .as_str()
            .map(String::from)
            .or_else(|| inputs["clearance"].as_f64().map(|value| value.to_string()))
            .unwrap_or_else(|| "normal".into());
        let mut spec = HashMap::from([
            ("designation".into(), designation.into()),
            ("internal".into(), internal.to_string()),
            ("form".into(), form.into()),
            ("left_hand".into(), left_hand.to_string()),
            ("clearance".into(), clearance),
        ]);
        // A mating part is cut as deep as its source.
        if let Some(depth) = inputs["tooth_depth"].as_str().filter(|v| !v.is_empty()) {
            spec.insert("tooth_depth".into(), depth.into());
        }
        Some(spec)
    }

    /// Every step and its most recent diagnostic, in recipe order.
    pub fn steps(&self) -> Vec<StepSummary> {
        self.summaries(|_, _| None)
            .into_iter()
            .filter_map(Result::err)
            .map(|step| *step)
            .collect()
    }

    /// `steps`, with each step that reads the same in `earlier` given as its place in that model's list: on a long
    /// history nearly every step does, and describing them all again took a fifth of an Undo.
    pub fn steps_after(&self, earlier: &Model) -> Vec<Result<usize, Box<StepSummary>>> {
        let theirs = earlier.features();
        let their_ids = step_ids(theirs);
        let places: HashMap<&str, usize> = (theirs.iter().enumerate())
            .filter_map(|(at, f)| Some((f["id"].as_str()?, at)))
            .collect();
        let steps = self.summaries(|f, ids| {
            let id = f["id"].as_str()?;
            let at = *places.get(id)?;
            // What a construction step made follows from the steps before it, and what a step needs repaired from
            // which steps there are: neither shows in the step itself.
            let same = crate::signatures::same(f, &theirs[at])
                && self.payload["diagnostics"][id] == earlier.payload["diagnostics"][id]
                && self.payload["diagnostics"][id]["state"] != "needs_attention"
                && !lost_binding(f, ids)
                && !lost_binding(f, &their_ids)
                && crate::construction::Kind::from_feature(f["type"].as_str()?).is_none();
            same.then_some(at)
        });
        debug_assert!({
            let (all, before) = (self.steps(), earlier.steps());
            let read = |(step, now): (&Result<usize, Box<StepSummary>>, &StepSummary)| match step {
                Ok(at) => before[*at] == *now,
                Err(step) => **step == *now,
            };
            all.len() == steps.len() && steps.iter().zip(&all).all(read)
        });
        steps
    }

    fn features(&self) -> &[Value] {
        self.payload["features"]
            .as_array()
            .map_or(&[][..], Vec::as_slice)
    }

    /// Each step described, or as `known` has it already.
    fn summaries(
        &self,
        known: impl Fn(&Value, &HashSet<&str>) -> Option<usize>,
    ) -> Vec<Result<usize, Box<StepSummary>>> {
        let features = self.features();
        let ids = step_ids(features);
        let current = std::cell::OnceCell::new();
        features
            .iter()
            .map(|f| {
                if let Some(at) = known(f, &ids) {
                    return Ok(at);
                }
                let text = |v: &Value| v.as_str().unwrap_or("").to_string();
                let id = text(&f["id"]);
                let diagnostic = &self.payload["diagnostics"][&id];
                // Saved as built but bound to an input that is gone: its first rebuild needs a repair.
                let lost = diagnostic["state"].as_str().is_none_or(|state| state == "ok")
                    && f["suppressed"] != true
                    && lost_binding(f, &ids);
                let state = if lost {
                    "needs_attention"
                } else {
                    diagnostic["state"].as_str().unwrap_or("ok")
                };
                let datum = (state == "ok")
                    .then(|| {
                        crate::construction::Kind::from_feature(f["type"].as_str()?)?;
                        if f["suppressed"] == true {
                            return None;
                        }
                        let signatures =
                            current.get_or_init(|| signatures(&self.payload).unwrap_or_default());
                        let key = signatures.get(&id)?;
                        self.cached_datum(f, key)
                    })
                    .flatten();
                let triple = |value: &Value| -> Option<Vec<f64>> {
                    let [x, y, z] = value.as_array()?.as_slice() else {
                        return None;
                    };
                    Some(vec![x.as_f64()?, y.as_f64()?, z.as_f64()?])
                };
                let construction_plane = datum
                    .filter(|output| output["kind"] == "ConstructionPlane")
                    .and_then(|output| {
                        ["origin", "normal", "x_axis"]
                            .into_iter()
                            .map(|key| Some((key.into(), triple(&output["data"][key])?)))
                            .collect()
                    });
                let reference_axis =
                    datum.and_then(|output| triple(&output["data"]["direction"]));
                let reference_point = datum.and_then(|output| {
                    triple(&output["data"]["position"]).or_else(|| triple(&output["data"]["origin"]))
                });
                Err(Box::new(StepSummary {
                    id,
                    name: text(&f["name"]),
                    kind: text(&f["type"]),
                    state: state.into(),
                    message: if lost {
                        Some("An input this step was built from has been deleted. Choose a replacement with Repair input, or undo the deletion.".into())
                    } else {
                        diagnostic["message"]
                            .as_str()
                            .filter(|message| !message.is_empty())
                            .map(String::from)
                    },
                    missing_input: (state == "needs_attention")
                        .then(|| missing_references(f, &ids).into_iter().next())
                        .flatten(),
                    more_missing: if state == "needs_attention" {
                        missing_references(f, &ids).into_iter().skip(1).collect()
                    } else {
                        Vec::new()
                    },
                    face_settings: edit_values(
                        f,
                        face_edit_fields(&f["type"]).or_else(|| body_edit_fields(&f["type"])),
                    )
                    .map(|mut settings| {
                        if f["type"] == "arrange" {
                            arrangement_picks(f, &mut settings);
                        }
                        if f["type"] == "drawer_organizer" {
                            settings.insert("layout".into(), organizer_layout(f).to_string());
                        }
                        settings
                    }),
                    shape_settings: edit_values(f, shape_edit_fields(&f["type"])),
                    matching_thread: (state == "ok").then(|| Self::matching_thread(f)).flatten(),
                    construction_plane,
                    reference_point,
                    reference_axis,
                }))
            })
            .collect()
    }

    /// What construction step `feature` made, as its saved result under signature `key` has it.
    fn cached_datum(&self, feature: &Value, key: &str) -> Option<&Value> {
        let name = format!("__construction__{}", feature["name"].as_str()?);
        let id = feature["output_ids"][name].as_str()?;
        let entry = &self.payload["cache"]["entries"][key];
        if entry["version"] != CACHE_VERSION || entry["feature_id"] != feature["id"] {
            return None;
        }
        Some(&entry["outputs"][id])
    }

    /// Rebuild after changing a step's editable expressions. The source ID,
    /// bindings and every input the user left alone are kept.
    pub fn edit_step_settings(
        &mut self,
        step_id: &str,
        changes: HashMap<String, String>,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (position, mut updated) = self.recipe(step_id)?;
        let allowed = face_edit_fields(&updated["type"])
            .or_else(|| body_edit_fields(&updated["type"]))
            .or_else(|| shape_edit_fields(&updated["type"]))
            .ok_or("This history step has no editable settings.")?;
        // A face pattern is edited whole (`edit_arrangement`); only a row's settings change one by one.
        let allowed: &[&str] = if updated["type"] == "arrange" {
            &["mode", "axis", "gap"]
        } else {
            allowed
        };
        // A joint's spots come as a list, and a preview may ask how they rate (`spots`) or to see the parts apart.
        let mut changes = changes;
        let (mut placed, mut asked) = (None, Vec::new());
        let rails = matches!(
            updated["inputs"]["style"].as_str(),
            Some("dovetail" | "t_rail" | "tongue_groove")
        );
        // A joint's spots, or a hole's places on its face.
        let spot_key = match updated["type"].as_str() {
            Some("clip_joint") if !rails => Some("anchors"),
            Some("hole") => Some("positions"),
            _ => None,
        };
        if let Some(text) = spot_key.and_then(|key| changes.remove(key)) {
            let list = serde_json::from_str(&text)
                .map_err(|_| "A position on the face could not be read.".to_string())?;
            placed = Some(read_anchors(&list)?);
        }
        if spot_key.is_some() || updated["type"] == "text" {
            for key in ["spots", "apart"] {
                if changes.remove(key).as_deref() == Some("true") {
                    asked.push(key);
                }
            }
        }
        if (changes.is_empty() && placed.is_none() && asked.is_empty())
            || changes.keys().any(|key| !allowed.contains(&key.as_str()))
        {
            return Err("Choose a setting to edit on this history step.".into());
        }
        let inputs = updated["inputs"]
            .as_object_mut()
            .ok_or("The original step settings are missing.")?;
        for (key, value) in changes {
            if value.is_empty()
                && matches!(
                    key.as_str(),
                    "counterbore_diameter"
                        | "counterbore_depth"
                        | "countersink_diameter"
                        | "tooth_depth"
                )
            {
                inputs.remove(&key);
                continue;
            }
            let value = match key.as_str() {
                "left_hand" | "resize" | "keep" | "keep_tool" | "flip" | "stop" | "counterbore" => {
                    json!(value == "true")
                }
                _ => Value::String(value),
            };
            inputs.insert(key, value);
        }
        for key in asked {
            inputs.insert(key.into(), json!(true));
        }
        match placed {
            // No places left: a hole goes back to the middle of its face, a joint is laid out again.
            Some(placed) if spot_key == Some("positions") => {
                let placed = if placed.is_empty() {
                    vec![[0.0, 0.0]]
                } else {
                    placed
                };
                inputs.remove("position");
                inputs.insert("positions".into(), json!(placed));
            }
            Some(placed) => {
                let placement = if placed.is_empty() { "auto" } else { "manual" };
                inputs.insert("placement".into(), json!(placement));
                inputs.insert("anchors".into(), json!(placed));
            }
            None => {}
        }
        if updated["type"] == "clip_joint"
            && updated["inputs"]["clip_version"] == 2
            && updated["inputs"]["style"] == "connector"
        {
            self.refresh_connectors(position, &mut updated, original, shown)?;
        }
        self.rebuild_recipe(position, updated, "Edit step", original, shown)
    }

    /// A printed connector is a part of its own, so after an edit the joint's list of parts has to match what it now
    /// makes. It's built once with names to spare, then keeps only those that come out: the ones it had first, so
    /// they stay the same parts.
    fn refresh_connectors(
        &self,
        position: usize,
        updated: &mut Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<(), String> {
        let id = updated["id"]
            .as_str()
            .ok_or("This step has no identity.")?
            .to_owned();
        let strings = |value: &Value| -> Vec<String> {
            let list = value.as_array().into_iter().flatten();
            list.filter_map(|v| v.as_str().map(String::from)).collect()
        };
        let mut outputs = strings(&updated["outputs"]);
        let own = outputs.split_off(outputs.len().min(2));
        let taken: HashSet<String> = ["bodies", "groups"]
            .iter()
            .flat_map(|key| self.list(key))
            .filter_map(|v| v.get("name")?.as_str().map(String::from))
            .filter(|name| !own.contains(name))
            .collect();
        let inputs = &updated["inputs"];
        let by_hand = inputs["anchors"]
            .as_array()
            .filter(|_| inputs["placement"] == "manual")
            .map(Vec::len);
        // A count of 0 spaces them out, up to the most there can be.
        let count = inputs["count"].as_u64().filter(|count| *count > 0);
        let wanted = by_hand.unwrap_or_else(|| count.map_or(64, |count| count.min(64) as usize));
        let mut names: Vec<String> = Vec::new();
        let fresh = (1..).map(|suffix| match suffix {
            1 => "Clip".to_string(),
            _ => format!("Clip{suffix}"),
        });
        for name in own
            .iter()
            .cloned()
            .chain(strings(&inputs["connector_names"]))
            .chain(fresh)
        {
            if names.len() >= wanted {
                break;
            }
            if !taken.contains(&name) && !names.contains(&name) {
                names.push(name);
            }
        }
        let ids = updated["output_ids"].clone();
        let id_of_step = id.clone();
        let with = |step: &mut Value, made: &[String]| {
            let all: Vec<String> = outputs
                .iter()
                .cloned()
                .chain(made.iter().cloned())
                .collect();
            let output_ids: Map<String, Value> = all
                .iter()
                .map(|name| {
                    let id = ids.get(name).cloned();
                    let id =
                        id.unwrap_or_else(|| json!(crate::graph::output_id(&id_of_step, name)));
                    (name.clone(), id)
                })
                .collect();
            step["outputs"] = json!(all);
            step["output_ids"] = Value::Object(output_ids);
        };
        updated["inputs"]["connector_names"] = json!(names);
        let mut trial = updated.clone();
        with(&mut trial, &names);
        let mut candidate = self.clone();
        candidate.payload["features"][position] = trial;
        let report = crate::rebuild::rebuild(
            &mut candidate,
            original,
            shown,
            &BTreeSet::from([id.clone()]),
        )?;
        if let Some(error) = report.failures.get(&id) {
            return Err(error.clone());
        }
        let made: Vec<String> = names
            .into_iter()
            .filter(|name| {
                let found = report.bodies.iter().find(|body| &body.name == name);
                found.is_some_and(|body| body.shape.is_some())
            })
            .collect();
        with(updated, &made);
        Ok(())
    }

    /// Rebind a deleted Combine tool or Align target to a selected object.
    /// The original feature ID, unrelated inputs and its undo branch survive.
    /// `more`: replacements for a Combine's other lost tools, as (missing object ID, body ID); every lost
    /// input has to be replaced in the one repair, or the step still cannot rebuild.
    #[allow(clippy::too_many_arguments)]
    pub fn repair_reference(
        &mut self,
        step_id: &str,
        missing_id: &str,
        body_id: &str,
        face: Option<u32>,
        more: &[(String, String)],
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (position, mut updated) = self.recipe(step_id)?;
        let ids: HashSet<_> = self.payload["features"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|f| f["id"].as_str())
            .collect();
        let missing = missing_references(&updated, &ids);
        if missing.len() != more.len() + 1 {
            return Err("Choose a replacement for each missing input.".into());
        }
        let mut chosen = HashSet::new();
        for (missing_id, body_id) in std::iter::once((missing_id, body_id)).chain(
            more.iter()
                .map(|(missing, body)| (missing.as_str(), body.as_str())),
        ) {
            if !chosen.insert(body_id) {
                return Err("Choose a different body for each missing input.".into());
            }
            let lost = missing
                .iter()
                .find(|reference| reference.object_id == missing_id)
                .ok_or("This step's missing input has changed.")?;
            self.replace_input(&mut updated, &ids, lost, body_id, face, shown)?;
        }
        self.rebuild_recipe(position, updated, "Repair input", original, shown)
    }

    /// Keep a step that needs repair as it last built, as one undoable step under the same ID, so the steps after
    /// it read it as before. A placement (an Align whose result is its input moved) becomes a Move to the same
    /// place, which the part can be moved and aligned on from; any other step becomes its last good shape,
    /// embedded, so earlier steps no longer reshape that part. Both are steps SimpleCAD 0.4.4 opens.
    pub fn keep_last_good(
        &mut self,
        step_id: &str,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (position, step) = self.recipe(step_id)?;
        if !self.lost_steps(self.order()).iter().any(|id| id == step_id) {
            return Err("This step builds as it is; there is nothing to keep.".into());
        }
        // What the step still writes: a Combine that kept its tool lists it, and a deleted one is `dropped`.
        let dropped = step["dropped"].as_array().cloned().unwrap_or_default();
        let written: Vec<&str> = step["outputs"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|name| !dropped.contains(name))
            .filter_map(Value::as_str)
            .collect();
        let [name] = written[..] else {
            return self.keep_several(step_id, original, shown);
        };
        let object = step["output_ids"][name]
            .as_str()
            .ok_or("This step's part has no identity.")?;
        let last = shown
            .get(object)
            .ok_or_else(|| format!("\"{name}\" has no shape to keep."))?;
        let label = format!("{} (kept)", step["name"].as_str().unwrap_or("Step"));
        let input = &step["inputs"]["body"];
        // The input as bound: its producing step and object (in `bindings`, or the reference itself).
        let alias = input["__body__"].as_str().unwrap_or_default();
        let bound = |key: &str| {
            step["bindings"][alias][key]
                .as_str()
                .or_else(|| input[key].as_str())
        };
        let placed = (step["type"] == "align")
            .then(|| {
                let from = crate::rebuild::saved_output(
                    self,
                    original,
                    bound("feature_id")?,
                    bound("object_id")?,
                )?;
                placement_move(&step, &label, name, object, &from, last)
            })
            .flatten();
        let updated = match placed {
            Some(moved) => moved,
            None => {
                let brep = occt::write_brep(last).map_err(|error| error.what().to_string())?;
                let asset = self.add_asset(&brep)?;
                json!({
                    "id": step_id, "type": "embedded_import", "name": label,
                    "inputs": { "asset": asset, "dx": 0.0, "dy": 0.0, "dz": 0.0 }, "outputs": [name],
                    "output_ids": { name: object }, "bindings": {}, "suppressed": false, "dropped": []
                })
            }
        };
        let before = self.clone();
        let report = self.rebuild_recipe(position, updated, "Keep as it is", original, shown)?;
        // What the kept step builds must be what was shown, or keeping it would move the part.
        let built = report
            .bodies
            .iter()
            .find(|body| body.id == object)
            .and_then(|body| body.shape.as_ref());
        if !built.is_some_and(|built| delete::same_shape(last, built)) {
            *self = before;
            return Err(format!(
                "\"{name}\" could not be kept exactly as it is. Repair its input instead."
            ));
        }
        Ok(report)
    }

    /// One lost input of `updated`, rebound to the body `body_id` (and its face `face`, for an Align).
    fn replace_input(
        &self,
        updated: &mut Value,
        ids: &HashSet<&str>,
        lost: &MissingInput,
        body_id: &str,
        face: Option<u32>,
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<(), String> {
        let body = self.payload["bodies"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|body| body["id"] == body_id)
            .ok_or("Select an existing body.")?;
        let name = body["name"].as_str().ok_or("This body has no name.")?;
        let producer = body["producer"]
            .as_str()
            .filter(|producer| ids.contains(producer))
            .ok_or("This body has no available modeling step.")?;
        let already_bound = updated["bindings"].as_object().is_some_and(|bindings| {
            bindings.iter().any(|(alias, binding)| {
                alias != &lost.name && (alias == name || binding["object_id"] == body_id)
            })
        });
        if Some(producer) == updated["id"].as_str() || already_bound {
            return Err("Select a body that is not already an input to this step.".into());
        }
        if lost.face {
            let index = face.ok_or("Select a replacement target face.")?;
            let shape = shown
                .get(body_id)
                .ok_or("This body has no visible geometry.")?;
            let mark =
                occt::face_fingerprint(shape, index).map_err(|error| error.what().to_string())?;
            let old_role = updated["inputs"]["target_face"]["__ref__"]["role"].clone();
            updated["inputs"]["target_face"] = json!({ "__ref__": {
                "feature_id": producer, "body": name, "body_id": body_id, "index_hint": index, "kind": "face", "role": old_role,
                "fingerprint": {"kind": "face", "geometry": mark.geometry, "measure": mark.measure, "center": mark.center,
                    "direction": mark.has_direction.then_some(mark.direction), "radius": mark.has_radius.then_some(mark.radius), "neighbours": []}
            }});
            crate::align::reframe_target(&mut updated["inputs"], shape, index)?;
        } else {
            let key = tools_key(updated);
            let value = &mut updated["inputs"][key];
            let tools = match value {
                Value::Array(tools) => tools.as_mut_slice(),
                value => std::slice::from_mut(value),
            };
            let tool = tools
                .iter_mut()
                .find(|tool| tool_name(tool) == Some(lost.name.as_str()))
                .ok_or("The old Combine tool could not be read.")?;
            *tool = json!({"__body__": name, "feature_id": producer, "object_id": body_id});
            for key in ["outputs", "dropped"] {
                if let Some(names) = updated[key].as_array_mut() {
                    names.retain(|name| name != &lost.name);
                }
            }
            let keep_tool = updated["inputs"]["keep_tool"].as_bool() == Some(true);
            if let Some(ids) = updated["output_ids"].as_object_mut() {
                ids.shift_remove(&lost.name);
                if keep_tool {
                    ids.insert(name.into(), json!(body_id));
                }
            }
        }
        let bindings = updated["bindings"]
            .as_object_mut()
            .ok_or("The old input was not bound.")?;
        bindings.shift_remove(&lost.name);
        bindings.insert(
            name.into(),
            json!({"feature_id": producer, "object_id": body_id}),
        );
        Ok(())
    }

    fn recipe(&self, step_id: &str) -> Result<(usize, Value), String> {
        self.payload["features"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
            .find(|(_, feature)| feature["id"] == step_id)
            .map(|(position, feature)| (position, feature.clone()))
            .ok_or_else(|| "This history step is no longer available.".into())
    }

    fn rebuild_recipe(
        &mut self,
        position: usize,
        updated: Value,
        label: &str,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let step_id = updated["id"]
            .as_str()
            .ok_or("This step has no identity.")?
            .to_owned();
        let before = self.document();
        let mut candidate = self.clone();
        candidate.payload["features"][position] = updated;
        if signatures(&candidate.payload).is_none() {
            return Err(
                "That input depends on the step you are repairing. Choose a different body.".into(),
            );
        }
        let stale = dependents(&candidate.payload, &BTreeSet::from([step_id.clone()]));
        let report = crate::rebuild::rebuild(&mut candidate, original, shown, &stale)?;
        if let Some(error) = report.failures.get(&step_id) {
            return Err(error.clone());
        }
        candidate.push_undo(label, before)?;
        *self = candidate;
        Ok(report)
    }

    /// A face reference as `naming.make_ref` writes it, anchored to the body's producing step.
    pub fn face_ref(&self, body: &str, index: u32, fingerprint: Value) -> Value {
        let producer = self
            .list("bodies")
            .iter()
            .find(|b| b.get("name").and_then(Value::as_str) == Some(body))
            .and_then(|b| b.get("producer")?.as_str().map(String::from))
            .unwrap_or_default();
        json!({
            "feature_id": producer, "kind": "face", "fingerprint": fingerprint,
            "index_hint": index, "role": "", "body": body, "body_id": "",
        })
    }

    /// The groups, as their names and members (body or group names), as SimpleCAD 0.4 saves them.
    pub fn groups(&self) -> Vec<(String, Vec<String>)> {
        self.list("groups")
            .iter()
            .filter_map(|group| {
                let members = group["members"]
                    .as_array()?
                    .iter()
                    .filter_map(Value::as_str);
                Some((
                    group["name"].as_str()?.to_owned(),
                    members.map(String::from).collect(),
                ))
            })
            .collect()
    }

    /// `Document.add_group`: organise bodies or groups under one new group, taking each out of the group
    /// it was in. A group is not geometry, so nothing is rebuilt; it is one undoable step.
    pub fn group(&mut self, members: &[String]) -> Result<String, String> {
        let known: HashSet<String> = ["bodies", "groups"]
            .iter()
            .flat_map(|key| self.list(key))
            .filter_map(|entry| entry["name"].as_str().map(String::from))
            .collect();
        let mut chosen: Vec<String> = Vec::new();
        for member in members {
            if known.contains(member) && !chosen.contains(member) {
                chosen.push(member.clone());
            }
        }
        if chosen.len() < 2 {
            return Err("Select two or more bodies to group.".into());
        }
        let before = self.document();
        let name = self.unique_name("Group");
        let groups = self.groups_mut();
        for group in groups.iter_mut() {
            if let Some(list) = group["members"].as_array_mut() {
                list.retain(|member| !chosen.iter().any(|name| member == name));
            }
        }
        // `Document._prune_groups`: a group left with nothing in it goes.
        groups.retain(|group| {
            group["members"]
                .as_array()
                .is_some_and(|list| !list.is_empty())
        });
        groups.push(json!({
            "name": name, "id": new_feature_id(), "members": chosen, "visible": true, "expanded": true,
        }));
        self.push_undo("Group", before)?;
        Ok(name)
    }

    /// Renames a part or a group, and everything that names it, as 0.2.0's `rename_body`: the steps that wrote it or use
    /// it (and a step called by its name), its faces' references, the groups it is in. What was built stays: each
    /// step's saved result is kept under the signature its new text gives, so nothing is rebuilt. One undo.
    pub fn rename_body(
        &mut self,
        old: &str,
        new: &str,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let new = new.trim();
        if new.is_empty() || new.chars().any(char::is_control) {
            return Err("A name needs at least one character, and no line breaks.".into());
        }
        if new.chars().count() > MOST_NAME {
            return Err(format!(
                "A name can be {MOST_NAME} characters long at most."
            ));
        }
        let is_body = |name: &str| self.list("bodies").iter().any(|body| body["name"] == name);
        let is_group = |name: &str| {
            self.list("groups")
                .iter()
                .any(|group| group["name"] == name)
        };
        if !is_body(old) && !is_group(old) {
            return Err(format!("There is no part called \"{old}\"."));
        }
        if new == old {
            return Err("That is already its name.".into());
        }
        if is_body(new) || is_group(new) {
            return Err(format!(
                "There is already a part or group called \"{new}\"."
            ));
        }
        let before = self.document();
        let was = crate::signatures::signatures(&self.payload)
            .ok_or("This project's steps could not be read.")?;
        let mut candidate = self.clone();
        rename_in(&mut candidate.payload, old, new);
        let now = crate::signatures::signatures(&candidate.payload)
            .ok_or("This project's steps could not be read.")?;
        // The saved results follow the steps to their new signatures.
        for (step, was) in &was {
            let Some(now) = now.get(step).filter(|now| *now != was) else {
                continue;
            };
            if let Some(entry) = candidate.payload["cache"]["entries"]
                .get(was.as_str())
                .cloned()
            {
                candidate.payload["cache"]["entries"][now.as_str()] = entry;
            }
        }
        if let Some(made) = candidate.payload["geometry"].as_object_mut() {
            for geometry in made.values_mut() {
                let step = geometry["feature_id"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                if let Some(now) = now.get(&step) {
                    geometry["signature"] = json!(now);
                }
            }
        }
        let report = crate::rebuild::rebuild(&mut candidate, original, shown, &BTreeSet::new())?;
        candidate.push_undo("Rename", before)?;
        *self = candidate;
        Ok(report)
    }

    /// How each part looks: its colour as `#rrggbb` and how solid it is, where either was set.
    pub fn appearances(&self) -> Vec<Appearance> {
        self.list("bodies")
            .iter()
            .filter_map(|body| {
                Some(Appearance {
                    name: body["name"].as_str()?.to_owned(),
                    color: body["color"].as_str().and_then(clean_colour),
                    opacity: body["metadata"]["opacity"]
                        .as_f64()
                        .filter(|opacity| (MOST_SEE_THROUGH..1.0).contains(opacity)),
                })
            })
            .collect()
    }

    /// Sets how the named parts look, as one undoable step: a colour (`Some(Some("#rrggbb"))`, or `Some(None)` for the
    /// default one) and an opacity (the same way; 1 is the default and is not kept). `None` leaves it as it is. The
    /// colour is kept as the part's own `color`, the opacity in its `metadata`: both survive a rebuild.
    pub fn set_appearance(
        &mut self,
        names: &[String],
        color: Option<Option<String>>,
        opacity: Option<Option<f64>>,
    ) -> Result<(), String> {
        if names.is_empty() {
            return Err("Select a part to colour.".into());
        }
        let color = color
            .map(|color| {
                color
                    .map(|text| clean_colour(&text).ok_or("A colour is written as #rrggbb."))
                    .transpose()
            })
            .transpose()?;
        let opacity = opacity
            .map(|opacity| {
                opacity
                    .map(|value| {
                        (value.is_finite() && (MOST_SEE_THROUGH..=1.0).contains(&value))
                            .then_some(value)
                            .ok_or("Opacity goes from 5% to 100%.")
                    })
                    .transpose()
            })
            .transpose()?;
        let known: HashSet<String> = self
            .list("bodies")
            .iter()
            .filter_map(|body| body["name"].as_str().map(String::from))
            .collect();
        if let Some(missing) = names.iter().find(|name| !known.contains(*name)) {
            return Err(format!("There is no part called \"{missing}\"."));
        }
        let before = self.document();
        if !self.payload["bodies"].is_array() {
            self.payload["bodies"] = json!([]);
        }
        for body in self.payload["bodies"].as_array_mut().into_iter().flatten() {
            if !body["name"]
                .as_str()
                .is_some_and(|name| names.iter().any(|each| each == name))
            {
                continue;
            }
            if let Some(color) = &color {
                body["color"] = color.clone().map_or(Value::Null, Value::String);
            }
            if let Some(opacity) = opacity {
                if !body["metadata"].is_object() {
                    body["metadata"] = json!({});
                }
                match opacity {
                    Some(value) if value < 1.0 => body["metadata"]["opacity"] = json!(value),
                    _ => {
                        body["metadata"]
                            .as_object_mut()
                            .map(|metadata| metadata.remove("opacity"));
                    }
                }
            }
        }
        self.push_undo("Colour", before)
    }

    /// `Document.ungroup`: dissolve a group. Its members return to where it sat, so a nested group's
    /// members are handed up to the parent rather than stranded at the top level.
    pub fn ungroup(&mut self, name: &str) -> Result<(), String> {
        let before = self.document();
        let groups = self.groups_mut();
        let index = groups
            .iter()
            .position(|group| group["name"] == name)
            .ok_or("There is no such group.")?;
        let members = groups.remove(index)["members"].clone();
        for group in groups.iter_mut() {
            if let Some(list) = group["members"].as_array_mut()
                && let Some(at) = list.iter().position(|member| member == name)
            {
                list.splice(at..=at, members.as_array().cloned().unwrap_or_default());
            }
        }
        self.push_undo("Ungroup", before)
    }

    /// SimpleCAD 0.4's Delete (`delete_selection`, `delete_group`, `_retire_body`): every step that writes a deleted
    /// body goes, unless it writes other bodies too, which it goes on writing (the deleted one joins its `dropped`).
    /// A step that goes takes the bodies it used up with it (a Combine's tools, a Split's part), and its id is
    /// retired. A step elsewhere that read a deleted body keeps its last good shape and offers Repair. `group`: a
    /// group deleted with its members, which `bodies` lists.
    pub fn delete_bodies(
        &mut self,
        bodies: &[String],
        group: Option<&str>,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        if bodies.is_empty() {
            return Err("Select a body to delete.".into());
        }
        let before = self.document();
        let mut candidate = self.clone();
        let (mut gone, mut changed) = (BTreeSet::new(), BTreeSet::new());
        for name in bodies {
            candidate.retire_body(name, &mut gone, &mut changed);
        }
        if !self.payload["retired_ids"].is_array() {
            candidate.payload["retired_ids"] = json!([]);
        }
        let retired = candidate.payload["retired_ids"]
            .as_array_mut()
            .expect("a list");
        for id in &gone {
            if !retired.iter().any(|known| known == id) {
                retired.push(json!(id));
            }
        }
        let forgotten: HashSet<&str> = bodies.iter().map(String::as_str).chain(group).collect();
        let groups = candidate.groups_mut();
        groups.retain(|entry| Some(entry["name"].as_str().unwrap_or_default()) != group);
        for entry in groups.iter_mut() {
            if let Some(members) = entry["members"].as_array_mut() {
                members.retain(|member| !member.as_str().is_some_and(|m| forgotten.contains(m)));
            }
        }
        changed.extend(gone.iter().cloned());
        let stale = dependents(&candidate.payload, &changed);
        let report = crate::rebuild::rebuild(&mut candidate, original, shown, &stale)?;
        candidate.prune_groups();
        candidate.push_undo("Delete", before)?;
        *self = candidate;
        Ok(report)
    }

    /// `_retire_body`: the steps writing `name` stop writing it, or go; `gone` collects the steps that go, `changed`
    /// those that stop.
    fn retire_body(
        &mut self,
        name: &str,
        gone: &mut BTreeSet<String>,
        changed: &mut BTreeSet<String>,
    ) {
        let writers: Vec<String> = self
            .list("features")
            .iter()
            .filter(|feature| {
                feature["outputs"]
                    .as_array()
                    .is_some_and(|outputs| outputs.iter().any(|o| o == name))
            })
            .filter_map(|feature| feature["id"].as_str().map(String::from))
            .collect();
        for id in writers {
            let features = self.payload["features"]
                .as_array_mut()
                .expect("a feature list");
            let Some(at) = features
                .iter()
                .position(|feature| feature["id"] == id.as_str())
            else {
                continue;
            };
            let feature = &mut features[at];
            let dropped: Vec<String> = feature["dropped"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|n| n.as_str().map(String::from))
                .collect();
            let others = feature["outputs"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .any(|output| output != name && !dropped.iter().any(|d| d == output));
            if others {
                let mut kept: BTreeSet<String> = dropped.into_iter().collect();
                kept.insert(name.to_string());
                feature["dropped"] = json!(kept);
                changed.insert(id);
                continue;
            }
            // Nothing left for it to write: it goes, and so do the bodies it used up, or deleting both halves of a
            // split would hand back the undivided part.
            let feature = features.remove(at);
            gone.insert(id);
            for source in crate::rebuild::consumed_bodies(&feature) {
                if source != name {
                    self.retire_body(&source, gone, changed);
                }
            }
        }
    }

    /// `_prune_groups`: a group keeps only members that are bodies or groups, and an empty group goes.
    fn prune_groups(&mut self) {
        let bodies: HashSet<String> = self
            .list("bodies")
            .iter()
            .filter_map(|b| b["name"].as_str().map(String::from))
            .collect();
        loop {
            let names: HashSet<String> = self
                .list("groups")
                .iter()
                .filter_map(|g| g["name"].as_str().map(String::from))
                .collect();
            let groups = self.groups_mut();
            for group in groups.iter_mut() {
                if let Some(members) = group["members"].as_array_mut() {
                    members.retain(|m| {
                        m.as_str()
                            .is_some_and(|m| bodies.contains(m) || names.contains(m))
                    });
                }
            }
            let before = groups.len();
            groups.retain(|group| group["members"].as_array().is_some_and(|m| !m.is_empty()));
            if groups.len() == before {
                break;
            }
        }
    }

    fn groups_mut(&mut self) -> &mut Vec<Value> {
        if !self.payload["groups"].is_array() {
            self.payload["groups"] = json!([]);
        }
        self.payload["groups"].as_array_mut().unwrap()
    }

    /// Round (fillet) or bevel (chamfer) edges of one body, as SimpleCAD 0.4's edge tools record them:
    /// each edge by its curve and its faces, so it is found again after the body changes upstream.
    pub fn add_edge_finish(
        &mut self,
        kind: &str,
        body: &str,
        edges: &[u32],
        value: &str,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (label, key) = match kind {
            "fillet" => ("Fillet", "radius"),
            "chamfer" => ("Chamfer", "distance"),
            _ => return Err("Choose Fillet or Chamfer.".into()),
        };
        if edges.is_empty() {
            return Err("Select the edges to round or bevel.".into());
        }
        let (producer, object) = self.editable(body)?;
        let shape = shown
            .get(&object)
            .ok_or("Select edges of a body with geometry.")?;
        let mut refs = Vec::with_capacity(edges.len());
        for &index in edges {
            refs.push(json!({ "__ref__": self.edge_ref(body, &object, shape, index)? }));
        }
        let mut candidate = self.clone();
        let name = candidate.unique_name(label);
        let feature = json!({
            "id": new_feature_id(), "type": kind, "name": name, "outputs": [body],
            "output_ids": { body: object },
            "inputs": {
                "body": { "__body__": body, "feature_id": producer, "object_id": object },
                "edges": refs, key: value,
            },
            "bindings": { body: { "feature_id": producer, "object_id": object } },
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, label, original, shown)
    }

    /// SimpleCAD 0.4's Hinge tool: knuckles along edge `edge` of `fixed`, joining it to `swinging`, with the
    /// settings `inputs` (type, fit, knuckles, stop, flip and the sizes, as expressions). A pin hinge adds its pin
    /// as a new body; a living hinge makes the two parts one.
    pub fn add_hinge(
        &mut self,
        fixed: &str,
        edge: u32,
        swinging: &str,
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        if fixed == swinging {
            return Err("A hinge joins two different parts: pick the edge on the fixed part and the part that swings.".into());
        }
        let kind = inputs["type"].as_str().unwrap_or("knuckle").to_string();
        if !matches!(kind.as_str(), "pin" | "knuckle" | "snap" | "living") {
            return Err(format!("Unknown hinge type: {kind}"));
        }
        let (producer_a, object_a) = self.editable(fixed)?;
        let (producer_b, object_b) = self.editable(swinging)?;
        let shape = shown
            .get(&object_a)
            .ok_or("Pick an edge of a body with geometry.")?;
        let edge = self.edge_ref(fixed, &object_a, shape, edge)?;
        let mut candidate = self.clone();
        let name = candidate.unique_name("Hinge");
        let id = new_feature_id();
        // The hinge tool's own pin naming: "Hinge pin", then "Hinge pin 2", ...
        let taken: HashSet<String> = ["bodies", "groups"]
            .iter()
            .flat_map(|key| {
                candidate
                    .list(key)
                    .iter()
                    .filter_map(|v| v.get("name")?.as_str().map(String::from))
                    .collect::<Vec<_>>()
            })
            .collect();
        let pin = std::iter::once("Hinge pin".to_string())
            .chain((2..).map(|index| format!("Hinge pin {index}")))
            .find(|name| !taken.contains(name))
            .expect("a free pin name");
        let settings = inputs
            .as_object_mut()
            .ok_or("The hinge settings could not be read.")?;
        settings.insert(
            "body_a".into(),
            json!({ "__body__": fixed, "feature_id": producer_a, "object_id": object_a }),
        );
        settings.insert(
            "body_b".into(),
            json!({ "__body__": swinging, "feature_id": producer_b, "object_id": object_b }),
        );
        settings.insert("edge".into(), json!({ "__ref__": edge }));
        settings.insert("names".into(), json!([pin]));
        let (outputs, output_ids) = match kind.as_str() {
            "living" => (json!([fixed]), json!({ fixed: object_a })),
            "pin" => (
                json!([fixed, swinging, pin]),
                json!({ fixed: object_a, swinging: object_b, pin.as_str(): crate::graph::output_id(&id, &pin) }),
            ),
            _ => (
                json!([fixed, swinging]),
                json!({ fixed: object_a, swinging: object_b }),
            ),
        };
        let feature = json!({
            "id": id, "type": "hinge", "name": name, "outputs": outputs, "output_ids": output_ids,
            "inputs": inputs,
            "bindings": {
                fixed: { "feature_id": producer_a, "object_id": object_a },
                swinging: { "feature_id": producer_b, "object_id": object_b },
            },
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, "Hinge", original, shown)
    }

    /// Line bodies up in a row along a world axis, with equal gaps between them or a fixed gap, as
    /// SimpleCAD 0.4's Arrange writes it. Every body is an input and an output, bound by object ID.
    /// ponytail: world rows only; a row seated on a target face, and the face patterns, are not made here yet.
    pub fn add_arrangement(
        &mut self,
        bodies: &[String],
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        if !inputs.is_object() {
            return Err("The arrangement settings could not be read.".into());
        }
        let mut refs = Vec::new();
        let mut bindings = Map::new();
        let mut output_ids = Map::new();
        for body in bodies {
            let (producer, object) = self.editable(body)?;
            if bindings.contains_key(body) {
                return Err("Choose each body once.".into());
            }
            refs.push(json!({ "__body__": body, "feature_id": producer, "object_id": object }));
            bindings.insert(
                body.clone(),
                json!({ "feature_id": producer, "object_id": object }),
            );
            output_ids.insert(body.clone(), json!(object));
        }
        let pattern = inputs["pattern"]
            .as_str()
            .is_some_and(|pattern| pattern != "row");
        if pattern {
            self.arrangement_refs(bodies, &mut inputs, &mut bindings, shown, None)?;
        } else {
            if bodies.len() < 2 {
                return Err("Choose two or more bodies to arrange.".into());
            }
            inputs["orient"] = json!(false);
        }
        inputs["bodies"] = Value::Array(refs);
        if inputs.get("normal_offset").is_none() {
            inputs["normal_offset"] = json!("0");
        }
        let mut candidate = self.clone();
        let name = candidate.unique_name("Arrange");
        let feature = json!({
            "id": new_feature_id(), "type": "arrange", "name": name, "outputs": bodies,
            "output_ids": output_ids, "inputs": inputs, "bindings": bindings,
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, "Arrange", original, shown)
    }

    /// Mirror, pattern, scale or combine one body in place, as SimpleCAD 0.4 records those steps.
    /// A Combine's `tools` arrive as body names and are bound, like the body, by object ID.
    pub fn add_body_operation(
        &mut self,
        kind: &str,
        body: &str,
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let label = match kind {
            "mirror" => "Mirror",
            "rectangular_pattern" => "Rectangular Pattern",
            "circular_pattern" => "Circular Pattern",
            "scale" => "Scale",
            "boolean" => "Combine",
            "split" => "Split",
            "draft" => "Draft",
            _ => return Err("Choose an operation.".into()),
        };
        if !inputs.is_object() {
            return Err("The operation settings could not be read.".into());
        }
        let (producer, object) = self.editable(body)?;
        inputs["body"] = json!({"__body__": body, "feature_id": producer, "object_id": object});
        if kind == "draft" {
            // `DraftFeature`'s inputs: the faces to taper as references, the pull and a point on the neutral plane.
            let shape = shown
                .get(&object)
                .ok_or("Pick faces of a body with geometry.")?;
            let picked = inputs["faces"]
                .as_array()
                .filter(|faces| !faces.is_empty())
                .ok_or("Pick the faces to taper.")?
                .clone();
            let mut faces = Vec::new();
            for face in picked {
                let index = face
                    .as_u64()
                    .and_then(|index| u32::try_from(index).ok())
                    .ok_or("Pick the faces to taper.")?;
                faces.push(
                    json!({ "__ref__": self.anchored_face_ref(body, &object, shape, index)? }),
                );
            }
            inputs["faces"] = Value::Array(faces);
            for key in ["neutral_plane", "pull_direction"] {
                let point = inputs[key]
                    .as_array()
                    .map(|values| values.iter().filter_map(Value::as_f64).count());
                if point != Some(3) {
                    return Err(format!(
                        "The draft's {} needs three coordinates.",
                        key.replace('_', " ")
                    ));
                }
            }
        }
        let mut bindings = Map::from_iter([(
            body.to_owned(),
            json!({ "feature_id": producer, "object_id": object }),
        )]);
        if kind == "boolean" {
            let mut tools = Vec::new();
            for tool in inputs["tools"]
                .as_array()
                .ok_or("Choose the bodies to combine with.")?
            {
                let tool = tool
                    .as_str()
                    .filter(|tool| *tool != body)
                    .ok_or("Choose a different body to combine with.")?;
                let (producer, object) = &self.editable(tool)?;
                let bound = json!({ "feature_id": producer, "object_id": object });
                if bindings.insert(tool.to_owned(), bound).is_some() {
                    return Err("Choose each tool body once.".into());
                }
                tools.push(json!({"__body__": tool, "feature_id": producer, "object_id": object}));
            }
            if tools.is_empty() {
                return Err("Choose the bodies to combine with.".into());
            }
            inputs["tools"] = Value::Array(tools);
        }
        let mut candidate = self.clone();
        let name = candidate.unique_name(label);
        let id = new_feature_id();
        // A split consumes the body and makes two new ones, named as SimpleCAD 0.4's split tool names them.
        let (outputs, output_ids) = if kind == "split" {
            let names = [
                candidate.unique_name(&format!("{body} A")),
                candidate.unique_name(&format!("{body} B")),
            ];
            inputs["names"] = json!(names);
            let ids: Map<String, Value> = names
                .iter()
                .map(|name| (name.clone(), json!(crate::graph::output_id(&id, name))))
                .collect();
            (json!(names), Value::Object(ids))
        } else {
            (json!([body]), json!({ body: object }))
        };
        let feature = json!({
            "id": id, "type": kind, "name": name, "outputs": outputs,
            "output_ids": output_ids, "inputs": inputs, "bindings": bindings,
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, label, original, shown)
    }

    /// A face pattern edited from History, as SimpleCAD 0.4's Arrange panel saves it: the settings replaced whole,
    /// each pick replaced when it was made again (`target_face`, `contact_faces` or `boundary_edges` sent) and kept
    /// as saved otherwise. The arranged bodies stay those the step already moves.
    pub fn edit_arrangement(
        &mut self,
        step_id: &str,
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (position, mut updated) = self.recipe(step_id)?;
        if updated["type"] != "arrange" || !inputs.is_object() {
            return Err("The arrangement settings could not be read.".into());
        }
        if !inputs["pattern"]
            .as_str()
            .is_some_and(|pattern| pattern != "row")
        {
            return Err("Choose a pattern to lay the objects out in.".into());
        }
        let saved = updated["inputs"].clone();
        let bodies: Vec<String> = saved["bodies"]
            .as_array()
            .into_iter()
            .flatten()
            .map(crate::rebuild::alias)
            .collect();
        let mut bindings = updated["bindings"].as_object().cloned().unwrap_or_default();
        let fields = inputs.as_object_mut().expect("an object");
        if !fields.contains_key("target_face") && fields.get("target") != Some(&json!("plate")) {
            for key in ["target_face", "target"] {
                if let Some(value) = saved.get(key) {
                    fields.insert(key.into(), value.clone());
                }
            }
        }
        for key in ["contact_faces", "boundary_edges"] {
            if !fields.contains_key(key)
                && let Some(value) = saved.get(key)
            {
                fields.insert(key.into(), value.clone());
            }
        }
        self.arrangement_refs(&bodies, &mut inputs, &mut bindings, shown, Some(position))?;
        let fields = inputs.as_object_mut().expect("an object");
        fields.insert("bodies".into(), saved["bodies"].clone());
        if !fields.contains_key("normal_offset") {
            fields.insert("normal_offset".into(), json!("0"));
        }
        updated["inputs"] = inputs;
        updated["bindings"] = Value::Object(bindings);
        self.rebuild_recipe(position, updated, "Edit step", original, shown)
    }

    /// A face pattern's picks as SimpleCAD 0.4's Arrange panel records them: the target face (or the build plate),
    /// a face for each body to stand on, and edges of the target face to keep the margin from. Each arrives as
    /// `{"body", "index"}`; the target's body is bound like the arranged ones.
    fn arrangement_refs(
        &self,
        bodies: &[String],
        inputs: &mut Value,
        bindings: &mut Map<String, Value>,
        shown: &HashMap<String, crate::rebuild::Shape>,
        position: Option<usize>,
    ) -> Result<(), String> {
        if bodies.is_empty() {
            return Err("Select at least one object to arrange.".into());
        }
        let pick = |value: &Value| -> Option<(String, u32)> {
            let body = value["body"].as_str()?.to_owned();
            let index = u32::try_from(value["index"].as_u64()?).ok()?;
            Some((body, index))
        };
        let shape_of = |object: &str| {
            shown
                .get(object)
                .ok_or("Pick faces of a body with geometry.")
        };
        let saved = |value: &Value| value.get("__ref__").is_some();
        let target = match inputs.get("target_face").filter(|value| !value.is_null()) {
            // As saved: its body is bound already.
            Some(value) if saved(value) => {
                let body = value["__ref__"]["body"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                let object = bindings
                    .get(&body)
                    .and_then(|b| b["object_id"].as_str())
                    .unwrap_or_default()
                    .to_owned();
                Some((body, object))
            }
            Some(value) => {
                let (body, index) = pick(value)
                    .ok_or("Click the face to arrange the objects on, or use the build plate.")?;
                if bodies.contains(&body) {
                    return Err("That face is on one of the objects being arranged. Pick another object's face.".into());
                }
                let (producer, object) = match position {
                    None => self.editable(&body)?,
                    Some(position) => {
                        self.latest_before(position).remove(&body).ok_or_else(|| {
                            format!(
                                "{body} was made after this arrangement; arrange it separately."
                            )
                        })?
                    }
                };
                let shape = shape_of(&object)?;
                let face = occt::sub_face(shape, index).map_err(|error| error.what().to_owned())?;
                let flat = occt::plane_frame(&face)
                    .map_err(|error| error.what().to_owned())?
                    .planar;
                if !flat
                    && !occt::cylinder_data(&face)
                        .map_err(|error| error.what().to_owned())?
                        .cylindrical
                {
                    return Err("Pick a flat face, or the round side of a cylinder.".into());
                }
                inputs["target_face"] =
                    json!({ "__ref__": self.anchored_face_ref(&body, &object, shape, index)? });
                bindings.insert(
                    body.clone(),
                    json!({ "feature_id": producer, "object_id": object }),
                );
                Some((body, object))
            }
            None if inputs["target"] == "plate" => None,
            None => {
                return Err(
                    "Click the face to arrange the objects on, or use the build plate.".into(),
                );
            }
        };
        // Each pick a body and index, or a reference as saved.
        type Picks = (Vec<Value>, Vec<(String, u32)>);
        let picks = |key: &str| -> Result<Picks, String> {
            let list = match inputs.get(key) {
                None | Some(Value::Null) => return Ok(Default::default()),
                Some(Value::Array(list)) => list,
                Some(_) => return Err(format!("The {key} could not be read.")),
            };
            let (kept, new): (Vec<&Value>, Vec<&Value>) = list.iter().partition(|v| saved(v));
            let new = new
                .into_iter()
                .map(|v| pick(v).ok_or_else(|| format!("The {key} could not be read.")))
                .collect::<Result<_, _>>()?;
            Ok((kept.into_iter().cloned().collect(), new))
        };
        let (mut contacts, picked) = picks("contact_faces")?;
        for (body, index) in picked {
            if !bodies.contains(&body) {
                return Err("Click a flat face on one of the objects being arranged.".into());
            }
            let object = bindings[&body]["object_id"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
            contacts.push(json!({ "__ref__": self.anchored_face_ref(&body, &object, shape_of(&object)?, index)? }));
        }
        let (mut edges, picked) = picks("boundary_edges")?;
        for (body, index) in picked {
            let Some((target_body, object)) = target.as_ref().filter(|(name, _)| *name == body)
            else {
                return Err("Only edges of the target face can bound it.".into());
            };
            edges.push(
                json!({ "__ref__": self.edge_ref(target_body, object, shape_of(object)?, index)? }),
            );
        }
        let fields = inputs.as_object_mut().expect("an object");
        for (key, list) in [("contact_faces", contacts), ("boundary_edges", edges)] {
            if list.is_empty() {
                fields.remove(key);
            } else {
                fields.insert(key.into(), Value::Array(list));
            }
        }
        fields.insert("frame_mode".into(), json!("reference"));
        Ok(())
    }

    /// An edge reference as SimpleCAD 0.4's edge tools write it: the curve, and its faces' summaries.
    fn edge_ref(
        &self,
        body: &str,
        object: &str,
        shape: &occt::Shape,
        index: u32,
    ) -> Result<Value, String> {
        let prints = occt::edge_fingerprints(shape).map_err(|error| error.what().to_owned())?;
        let print = prints
            .get(index as usize)
            .ok_or("Select edges of one body.")?;
        let curve = &print.curve;
        let neighbours: Vec<String> = print
            .neighbours
            .iter()
            .map(crate::rebuild::neighbour_summary)
            .collect();
        let mut reference = self.face_ref(
            body,
            index,
            json!({
                "kind": "edge", "geometry": curve.geometry, "measure": curve.measure,
                "center": curve.center, "direction": curve.has_direction.then_some(curve.direction),
                "radius": curve.has_radius.then_some(curve.radius), "neighbours": neighbours,
            }),
        );
        reference["kind"] = json!("edge");
        reference["body_id"] = json!(object);
        Ok(reference)
    }

    /// A face reference, anchored to its body by object ID, as Offset Plane writes it.
    fn anchored_face_ref(
        &self,
        body: &str,
        object: &str,
        shape: &occt::Shape,
        index: u32,
    ) -> Result<Value, String> {
        let mark = occt::face_fingerprint(shape, index).map_err(|error| error.what().to_owned())?;
        let mut reference = self.face_ref(
            body,
            index,
            json!({
                "kind": "face", "geometry": mark.geometry, "measure": mark.measure,
                "center": mark.center, "direction": mark.has_direction.then_some(mark.direction),
                "radius": mark.has_radius.then_some(mark.radius), "neighbours": [],
            }),
        );
        reference["body_id"] = json!(object);
        Ok(reference)
    }

    /// Stack of several parts as one step: face `moving` is set down on face `target`, and the `also` parts move
    /// with it, keeping their places. The step is an `align` with `also` in its inputs, which older steps don't have.
    pub fn add_stack(
        &mut self,
        moving: (&str, u32),
        also: &[String],
        target: (&str, u32),
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let moved: Vec<&str> = std::iter::once(moving.0)
            .chain(also.iter().map(String::as_str))
            .collect();
        let apart: HashSet<&str> = moved.iter().copied().collect();
        if apart.len() != moved.len() || apart.contains(target.0) {
            return Err("Stack parts onto a different part.".into());
        }
        let mut bindings = Map::new();
        let mut objects = Map::new();
        let mut shapes = HashMap::new();
        for name in moved.iter().copied().chain([target.0]) {
            let (producer, object) = self.editable(name)?;
            let shape = shown
                .get(&object)
                .ok_or_else(|| format!("\"{name}\" has no shape to stack."))?;
            shapes.insert(name, shape.clone());
            bindings.insert(
                name.to_owned(),
                json!({ "feature_id": producer, "object_id": object }),
            );
            if name != target.0 {
                objects.insert(name.to_owned(), json!(object));
            }
        }
        let first = crate::align::PickedFace {
            name: moving.0,
            shape: &shapes[moving.0],
            index: moving.1,
        };
        let onto = crate::align::PickedFace {
            name: target.0,
            shape: &shapes[target.0],
            index: target.1,
        };
        crate::align::stack_inputs(self, &first, &onto, &mut inputs)?;
        inputs["also"] = also
            .iter()
            .map(|name| json!({ "__body__": name }))
            .collect();
        let others: Vec<(&str, &occt::Shape)> = also
            .iter()
            .map(|name| (name.as_str(), &*shapes[name.as_str()]))
            .map(|(name, shape)| (name, &**shape))
            .collect();
        let (_, placement) = crate::align::solve_new(&inputs, &first, &others, &onto)?;
        let mut candidate = self.clone();
        let name = candidate.unique_name("Stack");
        let id = new_feature_id();
        let feature = json!({
            "id": id, "type": "align", "name": name, "outputs": moved,
            "output_ids": objects, "inputs": inputs, "bindings": bindings, "dropped": [], "suppressed": false,
        });
        let mut report = self.add_rebuilt_recipe(candidate, feature, "Stack", original, shown)?;
        // The guides on the target face, for the window; only for the step just added.
        if let Some(note) = placement.note {
            report.notes = [(id, json!({ "placement": note }))].into_iter().collect();
        }
        Ok(report)
    }

    /// SimpleCAD 0.4's Threaded connection: a shaft (round face `a` or `b`) and its mating hole on another part,
    /// threaded together as one step. `inputs` holds the designation (empty for the closest standard size), the
    /// clearance preset, the profile form and the threaded length (0 for full engagement).
    pub fn add_threaded_connection(
        &mut self,
        a: (&str, u32),
        b: (&str, u32),
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        if a.0 == b.0 {
            return Err("Select the shaft on one part and its mating hole on the other.".into());
        }
        if !inputs.is_object() {
            return Err("The thread settings could not be read.".into());
        }
        if inputs["designation"].as_str() == Some("") {
            inputs
                .as_object_mut()
                .expect("an object")
                .remove("designation");
        }
        inputs[crate::thread::WALL_CHECK] = json!(true);
        let mut bindings = Map::new();
        let mut objects = Map::new();
        for (key, (body, index)) in [("a", a), ("b", b)] {
            let (producer, object) = self.editable(body)?;
            let shape = shown
                .get(&object)
                .ok_or("Pick round faces of bodies with geometry.")?;
            inputs[format!("body_{key}")] =
                json!({ "__body__": body, "feature_id": producer, "object_id": object });
            inputs[format!("face_{key}")] =
                json!({ "__ref__": self.anchored_face_ref(body, &object, shape, index)? });
            bindings.insert(
                body.to_owned(),
                json!({ "feature_id": producer, "object_id": object }),
            );
            objects.insert(body.to_owned(), json!(object));
        }
        let mut candidate = self.clone();
        let name = candidate.unique_name("Threaded Connection");
        let feature = json!({
            "id": new_feature_id(), "type": "threaded_connection", "name": name, "outputs": [a.0, b.0],
            "output_ids": objects, "inputs": inputs, "bindings": bindings, "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, "Threaded Connection", original, shown)
    }

    /// SimpleCAD 0.4's Clip Joint: face `a` of one part meets face `b` of another, written as 0.4's tool writes
    /// it. `inputs` holds the `style` (printed connector, snap tab or tab & slot), size, retention, material, the
    /// clearances, `count` (0 for as many as `spacing` gives), spacing, edge offset and `seat`, and for the
    /// styles that grow from one part, `male` ("a" or "b": the part carrying the tabs). A connector joint cuts
    /// paired sockets and makes removable connectors, named Clip, Clip2, ...; like 0.4, names are reserved for
    /// every connector there could be, and the step's outputs are the ones it makes.
    pub fn add_clip_joint(
        &mut self,
        a: (&str, u32),
        b: (&str, u32),
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        const MAX_CONNECTORS: u64 = 64;
        if a.0 == b.0 {
            return Err("Joining needs faces on two different parts.".into());
        }
        if !inputs.is_object() {
            return Err("The clip settings could not be read.".into());
        }
        let count = inputs["count"]
            .as_u64()
            .filter(|count| *count <= MAX_CONNECTORS)
            .ok_or("Choose up to 64 connectors, or 0 to space them out.")?;
        let style = inputs["style"].as_str().unwrap_or("connector").to_owned();
        let sliding = ["dovetail", "t_rail", "tongue_groove"].contains(&style.as_str());
        if !sliding
            && !["connector", "snap_tab", "tab_slot", "peg", "screw", "hook"]
                .contains(&style.as_str())
        {
            return Err(
                "Choose a printed connector, snap tab, tab & slot or sliding joint.".into(),
            );
        }
        let connectors = style == "connector";
        let turn = inputs["rotation"].as_str().unwrap_or("0").to_owned();
        let placed = match inputs.get("anchors") {
            Some(anchors) => read_anchors(anchors)?,
            None => Vec::new(),
        };
        let male = match inputs["male"].as_str() {
            Some("b") if !connectors => "b",
            None | Some("a" | "b") => "a",
            Some(_) => return Err("The tabs go on the first part or the second.".into()),
        };
        let mut bindings = Map::new();
        let mut objects = Vec::new();
        for (key, (body, index)) in [("a", a), ("b", b)] {
            let (producer, object) = self.editable(body)?;
            let shape = shown
                .get(&object)
                .ok_or("Pick faces of bodies with geometry.")?;
            inputs[format!("body_{key}")] =
                json!({ "__body__": body, "feature_id": producer, "object_id": object });
            inputs[format!("face_{key}")] =
                json!({ "__ref__": self.anchored_face_ref(body, &object, shape, index)? });
            bindings.insert(
                body.to_owned(),
                json!({ "feature_id": producer, "object_id": object }),
            );
            objects.push(object);
        }
        let taken: HashSet<String> = ["bodies", "groups"]
            .iter()
            .flat_map(|key| {
                self.list(key)
                    .iter()
                    .filter_map(|v| v.get("name")?.as_str().map(String::from))
                    .collect::<Vec<_>>()
            })
            .collect();
        let names: Vec<String> = (1..)
            .map(|suffix| {
                if suffix == 1 {
                    "Clip".to_string()
                } else {
                    format!("Clip{suffix}")
                }
            })
            .filter(|name| !taken.contains(name))
            .take(if !connectors {
                0
            } else if !placed.is_empty() {
                placed.len() as u64
            } else if count == 0 {
                MAX_CONNECTORS
            } else {
                count
            } as usize)
            .collect();
        // Placed by hand when spots are given; otherwise laid out along the seam.
        let placement = if placed.is_empty() { "auto" } else { "manual" };
        for (key, value) in [
            ("clip_version", json!(2)),
            ("style", json!(style)),
            ("placement", json!(placement)),
            ("anchors", json!(placed)),
            ("male", json!(male)),
            ("rotation", json!(turn)),
            ("shift", json!("0")),
            ("connector_names", json!(names)),
        ] {
            inputs[key] = value;
        }
        let settings = inputs
            .as_object_mut()
            .ok_or("The clip settings could not be read.")?;
        let slide = settings.remove("slide");
        if ["peg", "screw", "hook"].contains(&style.as_str()) {
            // Round, or facing the way its slide direction says: there's nothing to turn.
            settings.remove("rotation");
        }
        if style == "peg" {
            // A peg has no snap, so neither of these means anything; History doesn't offer them.
            settings.remove("retention");
            settings.remove("material");
        }
        if style == "hook" {
            // A hook has no snap and no lead-in; its slide direction is History's to change.
            for key in ["retention", "material", "lead_in"] {
                settings.remove(key);
            }
            settings.entry("turn").or_insert(json!("0"));
        } else {
            settings.remove("turn");
        }
        if style == "screw" {
            // A screw has its own settings; these are the printed joints'.
            for key in [
                "retention",
                "material",
                "size",
                "clearance",
                "clearance_preset",
                "depth_clearance",
                "lead_in",
            ] {
                settings.remove(key);
            }
        }
        if sliding {
            // As SimpleCAD 0.4's Joint tool saves rails: no count, anchors, spacing, shift, turn, size or retention.
            let slide = slide
                .filter(Value::is_object)
                .ok_or("The rail settings could not be read.")?;
            for key in [
                "count",
                "anchors",
                "spacing",
                "shift",
                "rotation",
                "size",
                "retention",
            ] {
                settings.remove(key);
            }
            for key in [
                "rails",
                "insertion",
                "female_mode",
                "stop",
                "rail_width",
                "rail_height",
                "rail_angle",
                "rail_length",
            ] {
                settings.insert(key.into(), slide[key].clone());
            }
            if slide["detent"] == json!(false) {
                settings.insert("detent".into(), json!(0));
            }
            // A new step: a dovetail's groove keeps its clearance up the flanks (`parallel_flanks`).
            settings.insert("parallel_flanks".into(), json!(true));
        } else {
            settings.remove("slid_apart");
        }
        if inputs["seat"] == json!(true) {
            inputs["seat_x"] = json!(0.0);
            inputs["seat_y"] = json!(0.0);
        } else if let Some(settings) = inputs.as_object_mut() {
            settings.remove("seat");
        }
        let mut candidate = self.clone();
        let name = candidate.unique_name("Clip Joint");
        let id = new_feature_id();
        let feature = |made: &[String]| {
            let mut output_ids = Map::from_iter([
                (a.0.to_owned(), json!(objects[0])),
                (b.0.to_owned(), json!(objects[1])),
            ]);
            for connector in made {
                output_ids.insert(
                    connector.clone(),
                    json!(crate::graph::output_id(&id, connector)),
                );
            }
            let outputs: Vec<String> = [a.0, b.0]
                .into_iter()
                .map(String::from)
                .chain(made.iter().cloned())
                .collect();
            json!({
                "id": id, "type": "clip_joint", "name": name,
                "outputs": outputs,
                "output_ids": output_ids, "inputs": inputs, "bindings": bindings,
                "dropped": [], "suppressed": false,
            })
        };
        // Built once to learn which connectors it makes, then kept with only those as outputs.
        let mut trial = candidate.clone();
        trial.payload["features"]
            .as_array_mut()
            .ok_or("This project has no feature list.")?
            .push(feature(&names));
        let report =
            crate::rebuild::rebuild(&mut trial, original, shown, &BTreeSet::from([id.clone()]))?;
        if let Some(error) = report.failures.get(&id) {
            return Err(error.clone());
        }
        let made: Vec<String> = names
            .iter()
            .filter(|name| {
                report
                    .bodies
                    .iter()
                    .any(|body| &body.name == *name && body.shape.is_some())
            })
            .cloned()
            .collect();
        self.add_rebuilt_recipe(candidate, feature(&made), "Clip Joint", original, shown)
    }

    /// Section Replace: the replacement body's picked face set into the target body's picked face,
    /// written as SimpleCAD 0.4 writes it. The target is changed in place; the replacement is used up.
    #[allow(clippy::too_many_arguments)]
    pub fn add_section_replace(
        &mut self,
        target: (&str, u32),
        replacement: (&str, u32),
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        if target.0 == replacement.0 {
            return Err(
                "Pick the replacement's face on a different body from the target's.".into(),
            );
        }
        if !inputs.is_object() {
            return Err("The section settings could not be read.".into());
        }
        let mut bindings = Map::new();
        for (key, (body, index)) in [("target", target), ("replacement", replacement)] {
            let (producer, object) = self.editable(body)?;
            let shape = shown.get(&object).ok_or("Select a body with geometry.")?;
            inputs[key] = json!({ "__body__": body, "feature_id": producer, "object_id": object });
            inputs[format!("{key}_face")] =
                json!({ "__ref__": self.anchored_face_ref(body, &object, shape, index)? });
            bindings.insert(
                body.to_owned(),
                json!({ "feature_id": producer, "object_id": object }),
            );
        }
        let object = bindings[target.0]["object_id"].clone();
        let mut candidate = self.clone();
        let name = candidate.unique_name("Section Replace");
        let feature = json!({
            "id": new_feature_id(), "type": "section_replace", "name": name, "outputs": [target.0],
            "output_ids": { target.0: object }, "inputs": inputs, "bindings": bindings,
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, "Section Replace", original, shown)
    }

    /// A lid, cap, base or plug (`style` in `inputs`) made to fit the face picked on `body`: a part of its own, which
    /// follows that face when it changes.
    pub fn add_fitted_part(
        &mut self,
        (body, index): (&str, u32),
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let label = match inputs["style"].as_str() {
            Some("lid") => "Lid",
            Some("cap") => "Cap",
            Some("base") => "Base",
            Some("plug") => "Plug",
            _ => return Err("Choose a lid, a cap, a base or a plug.".into()),
        };
        let (producer, object) = self.editable(body)?;
        let shape = shown.get(&object).ok_or("Select a body with geometry.")?;
        inputs["face"] = json!({ "__ref__": self.anchored_face_ref(body, &object, shape, index)? });
        let mut candidate = self.clone();
        let name = candidate.unique_name(label);
        inputs["name"] = json!(name);
        let id = new_feature_id();
        let feature = json!({
            "id": id, "type": "fitted_part", "name": name, "outputs": [name],
            "output_ids": { &name: crate::graph::output_id(&id, &name) }, "inputs": inputs,
            "bindings": { body: { "feature_id": producer, "object_id": object } },
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, label, original, shown)
    }

    /// A drawer's organizer: one step whose `layout` (`organizer.rs`) makes a part for each item in it.
    pub fn add_organizer(
        &mut self,
        layout: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let mut candidate = self.clone();
        let name = candidate.unique_name(ORGANIZER);
        let mut feature = json!({
            "id": new_feature_id(), "type": "drawer_organizer", "name": name, "outputs": [],
            "output_ids": {}, "inputs": {}, "bindings": {}, "dropped": [], "suppressed": false,
        });
        candidate.lay_out(&mut feature, layout)?;
        self.add_rebuilt_recipe(candidate, feature, ORGANIZER, original, shown)
    }

    /// An organizer edited from History: its layout replaced whole. An item that was there before stays the same part,
    /// under the name it has now, so what was done to it since still applies; one left out is gone.
    pub fn edit_organizer(
        &mut self,
        step_id: &str,
        layout: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (position, mut updated) = self.recipe(step_id)?;
        if updated["type"] != "drawer_organizer" {
            return Err("That step is not a drawer organizer.".into());
        }
        self.clone().lay_out(&mut updated, layout)?;
        self.rebuild_recipe(position, updated, "Edit step", original, shown)
    }

    /// Gives organizer step `feature` a new layout: its parts' names and ids, one for each item, in order.
    fn lay_out(&mut self, feature: &mut Value, layout: Value) -> Result<(), String> {
        let id = feature["id"].as_str().unwrap_or_default().to_owned();
        let known: HashMap<String, (Value, Value)> = organizer_parts(feature)
            .into_iter()
            .map(|(key, name)| {
                let object = feature["output_ids"][&name].clone();
                (key, (json!(name), object))
            })
            .collect();
        let mut outputs = Vec::new();
        let mut ids = Map::new();
        for (key, label) in crate::organizer::parts(&layout)? {
            let (name, object) = match known.get(&key) {
                Some((name, object)) if object.is_string() => (name.clone(), object.clone()),
                // By the item, not by its name: a part renamed since leaves its first name free for another.
                _ => (
                    json!(self.unique_name(&label)),
                    json!(crate::graph::output_id(&id, &key)),
                ),
            };
            ids.insert(name.as_str().unwrap_or_default().to_owned(), object);
            outputs.push(name);
        }
        feature["outputs"] = Value::Array(outputs);
        feature["output_ids"] = Value::Object(ids);
        feature["inputs"] = layout;
        feature["dropped"] = json!([]);
        Ok(())
    }

    /// Midplane, Plane at Angle, Plane through Points, Tangent Plane, Axis or Point, written as SimpleCAD 0.4
    /// writes them: the picked faces and edges by reference, each body bound by object ID, and the
    /// settings in `inputs` (expressions, or a Plane through Points' three `points`).
    pub fn add_construction(
        &mut self,
        kind: &str,
        faces: &[(String, u32)],
        edges: &[(String, u32)],
        mut inputs: Value,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (label, wanted): (&str, &[(usize, usize)]) = match kind {
            "midplane" => ("Midplane", &[(2, 0)]),
            "plane_at_angle" => ("Plane at Angle", &[(1, 1)]),
            "plane_through_points" => ("Plane through Points", &[(0, 0)]),
            "tangent_plane" => ("Tangent Plane", &[(1, 0)]),
            "construction_axis" => ("Axis", &[(1, 0), (0, 1)]),
            "construction_point" => ("Point", &[(1, 0), (0, 0)]),
            _ => return Err("Choose a construction tool.".into()),
        };
        if !wanted.contains(&(faces.len(), edges.len())) {
            return Err(match kind {
                "midplane" => "Pick the two faces the midplane sits between.",
                "plane_at_angle" => "Pick a flat face and the edge to turn it about.",
                "tangent_plane" => "Pick the round face the plane touches.",
                "construction_axis" => "Pick an edge or a round face.",
                _ => "Pick one face, or none.",
            }
            .into());
        }
        if !inputs.is_object() {
            return Err("The construction settings could not be read.".into());
        }
        let latest = self.latest();
        let mut bindings = Map::new();
        let mut bind = |body: &str| -> Result<(String, &crate::rebuild::Shape), String> {
            let (producer, object) = latest.get(body).ok_or("Select a body with geometry.")?;
            bindings.insert(
                body.to_owned(),
                json!({ "feature_id": producer, "object_id": object }),
            );
            Ok((
                object.clone(),
                shown.get(object).ok_or("Select a body with geometry.")?,
            ))
        };
        let mut face_refs = Vec::new();
        for (body, index) in faces {
            let (object, shape) = bind(body)?;
            face_refs
                .push(json!({ "__ref__": self.anchored_face_ref(body, &object, shape, *index)? }));
        }
        let mut edge_refs = Vec::new();
        for (body, index) in edges {
            let (object, shape) = bind(body)?;
            edge_refs.push(json!({ "__ref__": self.edge_ref(body, &object, shape, *index)? }));
        }
        if kind == "midplane" {
            inputs["faces"] = Value::Array(face_refs);
        } else {
            if let Some(face) = face_refs.pop() {
                inputs["face"] = face;
            }
            if let Some(edge) = edge_refs.pop() {
                inputs["edge"] = edge;
            }
        }
        let mut candidate = self.clone();
        let name = candidate.unique_name(label);
        let id = new_feature_id();
        let output = format!("__construction__{name}");
        let feature = json!({
            "id": id, "type": kind, "name": name, "outputs": [output],
            "output_ids": { &output: crate::graph::output_id(&id, &output) },
            "inputs": inputs, "bindings": bindings, "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, label, original, shown)
    }

    pub fn add_offset_plane(
        &mut self,
        body: &str,
        index: u32,
        distance: &str,
        original: &[u8],
        shown: &HashMap<String, crate::rebuild::Shape>,
    ) -> Result<crate::rebuild::Report, String> {
        let (producer, object) = self.latest().remove(body).ok_or("Select a planar face.")?;
        let shape = shown.get(&object).ok_or("Select a body with geometry.")?;
        let mark = occt::face_fingerprint(shape, index).map_err(|error| error.what().to_owned())?;
        if mark.geometry != "plane" {
            return Err("An offset plane needs a flat face to offset from.".into());
        }
        let mut reference = self.face_ref(
            body,
            index,
            json!({
                "kind": "face", "geometry": mark.geometry, "measure": mark.measure,
                "center": mark.center, "direction": mark.has_direction.then_some(mark.direction),
                "radius": mark.has_radius.then_some(mark.radius), "neighbours": [],
            }),
        );
        reference["body_id"] = json!(object);

        let label = "Offset Plane";
        let mut candidate = self.clone();
        let name = candidate.unique_name(label);
        let id = new_feature_id();
        let output = format!("__construction__{name}");
        let feature = json!({
            "id": id, "type": "offset_plane", "name": name, "outputs": [output],
            "output_ids": { &output: crate::graph::output_id(&id, &output) },
            "inputs": { "face": { "__ref__": reference }, "distance": distance },
            "bindings": { body: { "feature_id": producer, "object_id": object } },
            "dropped": [], "suppressed": false,
        });
        self.add_rebuilt_recipe(candidate, feature, label, original, shown)
    }

    /// The Pull tool's step on `body`, its result `brep`: the feature the Python
    /// app's `add_feature` and dependency graph would write, its cached result and
    /// current geometry, and its undo step. Returns the new feature's id.
    pub fn push_pull(
        &mut self,
        body: &str,
        face: Value,
        distance: &str,
        brep: Vec<u8>,
    ) -> Result<String, String> {
        let id = new_feature_id();
        self.push_pull_as(&id, body, face, distance, brep)?;
        Ok(id)
    }

    fn push_pull_as(
        &mut self,
        id: &str,
        body: &str,
        face: Value,
        distance: &str,
        brep: Vec<u8>,
    ) -> Result<(), String> {
        let before = self.document();
        let (producer, object) = self.editable(body)?;
        let name = self.unique_name("Pull");
        let feature = json!({
            "id": id, "type": "push_pull", "name": name,
            "inputs": { "body": { "__body__": body }, "face": { "__ref__": face }, "distance": distance },
            "outputs": [body],
            "output_ids": { body: object },
            "bindings": { body: { "feature_id": producer, "object_id": object } },
            "suppressed": false,
            "dropped": [],
        });
        self.append_body_step(body, id, feature);
        self.record(id, "Pull", &object, Made::Brep(brep), before, "")
    }

    pub(crate) fn record_align(
        &mut self,
        moving: &str,
        target: &str,
        inputs: Value,
        brep: Vec<u8>,
        message: &str,
    ) -> Result<(), String> {
        let (moving_producer, object) = &self.editable(moving)?;
        let (target_producer, target_object) = &self.editable(target)?;
        let before = self.document();
        let id = new_feature_id();
        // The step type stays `align`; its name says Stack, as Align is now its own tool.
        let name = self.unique_name("Stack");
        let feature = json!({
            "id": id, "type": "align", "name": name, "inputs": inputs,
            "outputs": [moving], "output_ids": { moving: object },
            "bindings": {
                moving: { "feature_id": moving_producer, "object_id": object },
                target: { "feature_id": target_producer, "object_id": target_object },
            },
            "suppressed": false, "dropped": [],
        });
        self.append_body_step(moving, &id, feature);
        self.record(&id, "Stack", object, Made::Brep(brep), before, message)
    }

    pub(crate) fn record_body_feature(
        &mut self,
        body: &str,
        mut feature: Value,
        label: &str,
        made: Made,
        message: &str,
    ) -> Result<(), String> {
        let before = self.document();
        let latest = self.latest();
        let (producer, object) = &self.editable(body)?;
        let id = new_feature_id();
        feature["id"] = json!(id);
        feature["name"] = json!(self.unique_name(label));
        feature["outputs"] = json!([body]);
        feature["output_ids"] = json!({ body: object });
        let mut bindings = json!({ body: { "feature_id": producer, "object_id": object } });
        for input in crate::graph::input_names(
            feature["type"].as_str().unwrap_or_default(),
            &feature["inputs"],
        ) {
            if let Some((producer, object)) = latest.get(&input) {
                bindings[&input] = json!({ "feature_id": producer, "object_id": object });
            }
        }
        feature["bindings"] = bindings;
        feature["suppressed"] = json!(false);
        feature["dropped"] = json!([]);
        self.append_body_step(body, &id, feature);
        self.record(&id, label, object, made, before, message)
    }

    fn append_body_step(&mut self, body: &str, id: &str, feature: Value) {
        let payload = self.payload.as_object_mut().unwrap();
        payload
            .entry("features")
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .unwrap()
            .push(feature);
        for entry in payload
            .entry("bodies")
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .unwrap()
        {
            if entry.get("name").and_then(Value::as_str) == Some(body) {
                entry["producer"] = json!(id);
            }
        }
    }

    pub fn can_undo(&self) -> bool {
        self.has_history("undo")
    }

    pub fn can_redo(&self) -> bool {
        self.has_history("redo")
    }

    fn has_history(&self, stack: &str) -> bool {
        self.history_len(stack) > 0
    }

    /// How many steps there are to undo (`"undo"`) or redo (`"redo"`).
    pub fn history_len(&self, stack: &str) -> usize {
        self.history.stack(stack).map_or(0, Vec::len)
    }

    /// The `history` as `model.json` has it.
    pub fn history(&self) -> Value {
        self.history.value().unwrap_or(Value::Null)
    }

    /// Replaces the history, as `model.json` would have it.
    pub fn set_history(&mut self, history: Value) {
        self.history = History::read(Some(history));
    }

    pub fn undo(&mut self) -> Result<(), String> {
        self.move_cached_history(false)
    }

    pub fn redo(&mut self) -> Result<(), String> {
        self.move_cached_history(true)
    }

    fn move_cached_history(&mut self, redo: bool) -> Result<(), String> {
        let previous = self.payload.clone();
        let previous_history = self.history.clone();
        let producers = self.latest();
        let before =
            signatures(&self.payload).ok_or("This project's steps could not be fingerprinted.")?;
        let result = self
            .move_history(redo)
            .and_then(|_| self.show_cached_results(&producers, &before));
        if result.is_err() {
            self.payload = previous;
            self.history = previous_history;
        }
        result
    }

    /// Move a saved patch between the history stacks. The caller rebuilds at
    /// the desired history point, reusing cached outputs for its signatures.
    /// On an error the model may be left part-way: callers discard or restore it.
    pub fn move_history(&mut self, redo: bool) -> Result<BTreeSet<String>, String> {
        let current =
            signatures(&self.payload).ok_or("This project's history could not be read.")?;
        Ok(self.move_history_from(redo, current)?.0)
    }

    /// `move_history`, given the model's signatures as it is now. Also returns
    /// them as it is after, worked out again only for the steps the move touches.
    pub fn move_history_from(
        &mut self,
        redo: bool,
        current: BTreeMap<String, String>,
    ) -> Result<(BTreeSet<String>, BTreeMap<String, String>), String> {
        let unreadable = || "This project's history could not be read.".to_string();
        let (source, destination) = if redo {
            ("redo", "undo")
        } else {
            ("undo", "redo")
        };
        let action = self
            .history
            .stack(source)
            .and_then(|stack| stack.last())
            .cloned()
            .ok_or_else(|| format!("There is nothing to {source}."))?;
        if !action["patch"].is_object()
            || !action["label"].is_string()
            || !self.history.writable(destination)
        {
            return Err(unreadable());
        }
        let patch = &action["patch"];
        let inverse = self.inverse_patch(patch);
        let before = graph(&self.payload);
        let stale = self.apply_patch(patch);
        let after = graph(&self.payload);
        let mut stale_all = dependents_in(&before, &stale);
        stale_all.extend(dependents_in(&after, &stale));
        // A step's signature follows from its own state, those upstream and the
        // parameters, so only steps downstream of a changed one can differ.
        let next = if patch["collections"]["parameters"].is_object() {
            signatures(&self.payload)
        } else {
            let changed = dependents_in(&after, &stale_all);
            crate::signatures::signatures_after(&self.payload, &current, &changed)
        }
        .ok_or_else(unreadable)?;
        debug_assert_eq!(Some(&next), signatures(&self.payload).as_ref());
        stale_all.extend(
            current
                .keys()
                .filter(|id| current.get(*id) != next.get(*id))
                .cloned(),
        );
        let mut cache_keys: Vec<&String> =
            stale_all.iter().filter_map(|f| current.get(f)).collect();
        cache_keys.sort();
        cache_keys.dedup();
        let entry = json!({ "label": action["label"], "patch": inverse, "cache_keys": cache_keys });
        self.history.stack_mut(destination)?.push(Arc::new(entry));
        self.history.stack_mut(source)?.pop();
        Ok((stale_all, next))
    }

    /// `History._inverse_patch`: what puts back the entities `patch` names, as they are now.
    fn inverse_patch(&self, patch: &Value) -> Value {
        // `self.document()`, read in place: only the entities the patch names are copied.
        let null = Value::Null;
        let document = |key: &str| {
            if DOCUMENT_KEYS.contains(&key) {
                &self.payload[key]
            } else {
                &null
            }
        };
        let mut inverse = json!({ "values": {}, "collections": {} });
        for key in patch["values"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, _)| k)
        {
            let value = match key.as_str() {
                "title" | "counters" | "retired_ids" | "metadata" | "assets" => {
                    document(key).clone()
                }
                _ => Value::Null,
            };
            inverse["values"][key] = value;
        }
        for (key, change) in patch["sets"].as_object().into_iter().flatten() {
            let present: HashSet<&str> = match key.as_str() {
                "retired_ids" => document("retired_ids")
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .collect(),
                _ => HashSet::new(),
            };
            let items = |k: &str| change[k].as_array().cloned().unwrap_or_default();
            inverse["sets"][key] = json!({
                "add": items("remove").into_iter().filter(|i| i.as_str().is_some_and(|i| present.contains(i))).collect::<Vec<_>>(),
                "remove": items("add").into_iter().filter(|i| !i.as_str().is_some_and(|i| present.contains(i))).collect::<Vec<_>>(),
            });
        }
        for (key, change) in patch["keyed"].as_object().into_iter().flatten() {
            let empty = Map::new();
            let mapping = document(key).as_object().unwrap_or(&empty);
            let touched = touched(change);
            inverse["keyed"][key] = json!({
                "set": touched.iter().filter_map(|k| Some((k.clone(), mapping.get(k)?.clone()))).collect::<Map<_, _>>(),
                "remove": touched.iter().filter(|k| !mapping.contains_key(*k)).collect::<Vec<_>>(),
            });
        }
        for (key, change) in patch["collections"].as_object().into_iter().flatten() {
            let identity = COLLECTIONS
                .iter()
                .find(|(c, _)| c == key)
                .map_or("id", |(_, i)| *i);
            let items: Vec<(&str, &Value)> = document(key)
                .as_array()
                .into_iter()
                .flatten()
                .map(|item| (item[identity].as_str().unwrap_or(""), item))
                .collect();
            let touched = touched(change);
            let set: Map<String, Value> = items
                .iter()
                .filter(|(i, _)| touched.contains(*i))
                .map(|(i, item)| {
                    let mut item = (*item).clone();
                    // `Group.to_dict`, without the member ids the document adds.
                    if key == "groups" {
                        item.as_object_mut().map(|g| g.remove("member_ids"));
                    }
                    (i.to_string(), item)
                })
                .collect();
            let present: HashSet<&str> = items.iter().map(|(i, _)| *i).collect();
            let gone: Vec<&String> = touched
                .iter()
                .filter(|t| !present.contains(t.as_str()))
                .collect();
            // The list as `patch` will leave it, to see whether reversing it needs the order named.
            let current = items.iter().map(|(i, _)| *i);
            let removed = || {
                change["remove"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
            };
            let added = change["set"]
                .as_object()
                .into_iter()
                .flatten()
                .map(|(i, _)| i.as_str());
            let mut after = unordered(current.clone(), removed(), added);
            if let Some(order) = change["order"].as_array().filter(|o| !o.is_empty()) {
                let there: HashSet<&str> = after.iter().copied().collect();
                let named: Vec<&str> = order
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|i| there.contains(i))
                    .collect();
                let listed: HashSet<&str> = named.iter().copied().collect();
                let rest = after.into_iter().filter(|i| !listed.contains(i));
                after = named.iter().copied().chain(rest).collect();
            }
            let natural = unordered(
                after.into_iter(),
                gone.iter().map(|i| i.as_str()),
                set.keys().map(String::as_str),
            );
            let order = if natural.into_iter().eq(current.clone()) {
                Value::Null
            } else {
                json!(current.collect::<Vec<_>>())
            };
            let mut entry = Map::new();
            entry.insert("set".into(), Value::Object(set));
            entry.insert("remove".into(), json!(gone));
            entry.insert("order".into(), order);
            inverse["collections"][key] = Value::Object(entry);
        }
        inverse
    }

    /// `History._apply_entity_patch`: the entities `patch` names put in place.
    /// Returns the steps it added, removed or changed.
    ///
    /// ponytail: a parameter change marks nothing stale, so its dependents'
    /// results are not pinned in the redo step; the Rust app does not edit
    /// parameters yet, and the Python app rebuilds what is unpinned.
    fn apply_patch(&mut self, patch: &Value) -> BTreeSet<String> {
        let mut stale = BTreeSet::new();
        let collections = &patch["collections"];
        for (key, identity) in COLLECTIONS {
            let Some(change) = collections.get(*key).filter(|c| c.is_object()) else {
                continue;
            };
            // Taken, not copied; the list goes back below.
            let list = match self.payload.get_mut(*key).map(Value::take) {
                Some(Value::Array(list)) => list,
                _ => Vec::new(),
            };
            let mut current: Vec<(String, Value)> = list
                .into_iter()
                .map(|v| (v[*identity].as_str().unwrap_or("").to_string(), v))
                .collect();
            for ident in change["remove"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                if let Some(at) = current.iter().position(|(i, _)| i == ident) {
                    current.remove(at);
                    if *key == "features" {
                        stale.insert(ident.to_string());
                    }
                }
            }
            for (ident, state) in change["set"].as_object().into_iter().flatten() {
                let at = current.iter().position(|(i, _)| i == ident);
                let item = match (*key, at) {
                    ("features" | "parameters", _) => {
                        if *key == "features" && at.is_none_or(|a| &current[a].1 != state) {
                            stale.insert(ident.clone());
                        }
                        state.clone()
                    }
                    // Bodies and groups take the attributes the state names (`Body`, `Group` defaults).
                    (_, found) => {
                        let mut item = match found {
                            Some(a) => current[a].1.clone(),
                            None if *key == "bodies" => {
                                json!({ "id": ident, "name": state["name"], "visible": true,
                                "color": null, "producer": "", "metadata": {} })
                            }
                            None => {
                                json!({ "name": state["name"], "id": ident, "members": [], "visible": true, "expanded": true })
                            }
                        };
                        let attributes: &[&str] = if *key == "bodies" {
                            &["name", "visible", "color", "producer", "metadata"]
                        } else {
                            &["name", "members", "visible", "expanded"]
                        };
                        for a in attributes {
                            if let Some(v) = state.get(*a) {
                                item[*a] = v.clone();
                            }
                        }
                        if *key == "groups" {
                            item.as_object_mut().map(|g| g.remove("member_ids"));
                        }
                        item
                    }
                };
                match at {
                    Some(a) => current[a].1 = item,
                    None => current.push((ident.clone(), item)),
                }
            }
            // An empty order, like none, keeps the order there is.
            let order: Vec<String> = match change["order"].as_array() {
                Some(o) if !o.is_empty() => o
                    .iter()
                    .filter_map(|i| i.as_str().map(String::from))
                    .collect(),
                _ => current.iter().map(|(i, _)| i.clone()).collect(),
            };
            // The first entity of each ordered id, then the ones the order leaves out, moved
            // rather than copied (a repeated id, in a damaged file, is copied as before).
            let (ids, mut values): (Vec<String>, Vec<Option<Value>>) =
                current.into_iter().map(|(i, v)| (i, Some(v))).unzip();
            let mut first: HashMap<&str, usize> = HashMap::new();
            for (at, id) in ids.iter().enumerate() {
                first.entry(id.as_str()).or_insert(at);
            }
            let in_order: HashSet<&str> = order.iter().map(String::as_str).collect();
            let mut ordered: Vec<Value> = Vec::with_capacity(values.len());
            let mut placed: HashMap<usize, usize> = HashMap::new();
            for id in &order {
                if let Some(&at) = first.get(id.as_str()) {
                    match values[at].take() {
                        Some(value) => {
                            placed.insert(at, ordered.len());
                            ordered.push(value);
                        }
                        None => ordered.push(ordered[placed[&at]].clone()),
                    }
                }
            }
            for (at, id) in ids.iter().enumerate() {
                if !in_order.contains(id.as_str())
                    && let Some(value) = values[at].take()
                {
                    ordered.push(value);
                }
            }
            self.payload[*key] = Value::Array(ordered);
        }
        let payload = self.payload.as_object_mut().unwrap();
        for (key, value) in patch["values"].as_object().into_iter().flatten() {
            if ["title", "counters", "retired_ids", "metadata", "assets"].contains(&key.as_str()) {
                payload.insert(key.clone(), value.clone());
            }
        }
        if let Some(retired) = patch["sets"].get("retired_ids") {
            let strings = |v: &Value| -> BTreeSet<String> {
                v.as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|i| i.as_str().map(String::from))
                    .collect()
            };
            let mut set = strings(&payload["retired_ids"]);
            set.retain(|i| !strings(&retired["remove"]).contains(i));
            set.extend(strings(&retired["add"]));
            payload.insert("retired_ids".into(), json!(set));
        }
        if let Some(counters) = patch["keyed"].get("counters") {
            let map = payload.entry("counters").or_insert_with(|| json!({}));
            if let Some(map) = map.as_object_mut() {
                for name in counters["remove"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                {
                    map.remove(name);
                }
                for (k, v) in counters["set"].as_object().into_iter().flatten() {
                    map.insert(k.clone(), v.clone());
                }
            }
        }
        // `prepare_graph`: body ids and producers, group member ids, as the Python app then holds them.
        crate::graph::normalise(&mut self.payload);
        stale
    }

    /// Each body whose producer is not the one in `before` shown from its new
    /// producer's cached result, and the diagnostics of the steps there are, as
    /// saving after a rebuild writes them. Other bodies keep what they had.
    fn show_cached_results(
        &mut self,
        before: &BTreeMap<String, (String, String)>,
        previous_signatures: &BTreeMap<String, String>,
    ) -> Result<(), String> {
        let current =
            signatures(&self.payload).ok_or("This project's steps could not be fingerprinted.")?;
        let mut geometry = Map::new();
        for (name, (producer, object)) in self.latest() {
            if !self.list("bodies").iter().any(|b| b["name"] == json!(name)) {
                continue;
            }
            let signature = current.get(&producer).cloned().unwrap_or_default();
            if before.get(&name) == Some(&(producer.clone(), object.clone()))
                && previous_signatures.get(&producer) == current.get(&producer)
            {
                if let Some(saved) = self.payload["geometry"].get(&object) {
                    geometry.insert(object, saved.clone());
                }
                continue;
            }
            // A "located" result (a move) is its base's blob and a placement, as `rebuild` holds it.
            let output = &self.payload["cache"]["entries"][&signature]["outputs"][&object];
            let Some(sha) = output["sha256"]
                .as_str()
                .filter(|_| output["kind"] == "brep" || output["kind"] == "located")
            else {
                return Err(format!(
                    "\"{name}\" must be rebuilt to restore this history step."
                ));
            };
            let mut entry = json!({ "sha256": sha, "feature_id": producer, "signature": signature, "current": true });
            if let Some(placement) =
                crate::rebuild::location(output).filter(|_| output["kind"] == "located")
            {
                entry["location"] = json!(placement);
            }
            geometry.insert(object, entry);
        }
        let diagnostics: Map<String, Value> = self
            .list("features")
            .iter()
            .filter_map(|f| {
                let id = f["id"].as_str()?;
                let saved = self.payload["diagnostics"].get(id).cloned();
                Some((
                    id.to_string(),
                    saved.unwrap_or(json!({ "state": "ok", "message": "" })),
                ))
            })
            .collect();
        self.payload["geometry"] = Value::Object(geometry);
        self.payload["diagnostics"] = Value::Object(diagnostics);
        Ok(())
    }

    /// A new project holding one box, as the Shape panel makes it (`ShapePanel.commit`
    /// then `MainWindow.add_feature`); `brep` is the box, 40 × 30 × 20 at the origin.
    /// A new project, with nothing in it.
    pub fn empty() -> Self {
        Self::new(json!({
            "title": "Untitled", "counters": {}, "retired_ids": [], "parameters": [], "features": [],
            "bodies": [], "groups": [], "metadata": {}, "assets": [],
        }))
    }

    /// A project holding one box, as the Python app's new project did.
    pub fn new_box(brep: Vec<u8>) -> Result<Self, String> {
        Self::new_box_as(&new_feature_id(), brep)
    }

    fn new_box_as(id: &str, brep: Vec<u8>) -> Result<Self, String> {
        let mut model = Self::empty();
        model.record_primitive(
            id,
            "box",
            "Box",
            json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
            brep,
        )?;
        Ok(model)
    }

    pub(crate) fn add_primitive(
        &mut self,
        kind: &str,
        label: &str,
        inputs: Value,
        brep: Vec<u8>,
    ) -> Result<String, String> {
        self.record_primitive(&new_feature_id(), kind, label, inputs, brep)
    }

    /// Import each solid as its own editable feature, keeping all solids in
    /// one undo action. The asset remains available if that action is redone.
    pub fn add_imports(
        &mut self,
        parts: Vec<ImportedPart>,
        offset: [f64; 3],
    ) -> Result<Vec<String>, String> {
        let before = self.document();
        let undo_len = self.history_len("undo");
        let mut names = Vec::with_capacity(parts.len());
        for ImportedPart {
            name: label,
            asset: brep,
            placed,
            note,
        } in parts
        {
            let asset = self.add_asset(&brep)?;
            let [dx, dy, dz] = offset;
            let mut inputs = json!({ "asset": asset, "dx": dx, "dy": dy, "dz": dz });
            if !note.is_empty() {
                inputs["mesh_note"] = json!(note);
            }
            let name = self.record_primitive(
                &new_feature_id(),
                "embedded_import",
                &label,
                inputs,
                placed,
            )?;
            names.push(name);
        }
        if !names.is_empty() {
            self.history.stack_mut("undo")?.truncate(undo_len);
            self.push_undo("Import", before)?;
        }
        Ok(names)
    }

    /// A BREP added to the project's assets, saved with it, by its SHA-256.
    fn add_asset(&mut self, brep: &[u8]) -> Result<String, String> {
        let asset = format!("{:x}", Sha256::digest(brep));
        let assets = self
            .payload
            .as_object_mut()
            .ok_or("Invalid project.")?
            .entry("assets")
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .ok_or("This project's assets could not be read.")?;
        if !assets.iter().any(|other| other == &asset) {
            assets.push(json!(&asset));
            assets.sort_unstable_by(|a, b| a.as_str().cmp(&b.as_str()));
        }
        self.blobs
            .entry(asset.clone())
            .or_insert_with(|| brep.to_vec().into());
        self.new_assets.insert(asset.clone());
        Ok(asset)
    }

    fn record_primitive(
        &mut self,
        id: &str,
        kind: &str,
        label: &str,
        inputs: Value,
        brep: Vec<u8>,
    ) -> Result<String, String> {
        let note = inputs["mesh_note"].as_str().unwrap_or("").to_owned();
        // Named before the undo snapshot, as the panel does.
        let name = self.unique_name(label);
        let before = self.document();
        let object = crate::graph::output_id(id, &name);
        let payload = self.payload.as_object_mut().unwrap();
        payload["features"].as_array_mut().unwrap().push(json!({
            "id": id, "type": kind, "name": name, "inputs": inputs,
            "outputs": [name], "output_ids": { &name: object }, "bindings": {},
            "suppressed": false, "dropped": [],
        }));
        payload["bodies"].as_array_mut().unwrap().push(json!({
            "id": object, "name": name, "visible": true, "color": null, "producer": id, "metadata": {},
        }));
        self.record(id, label, &object, Made::Brep(brep), before, &note)?;
        Ok(name)
    }

    /// A step just added, `id` writing `object` as `brep`: its cached result,
    /// current geometry and diagnostics, and its undo step back to `before`
    /// (`History.record`, then `_finish_pending` at save).
    fn record(
        &mut self,
        id: &str,
        label: &str,
        object: &str,
        made: Made,
        before: Value,
        message: &str,
    ) -> Result<(), String> {
        let signature = signatures(&self.payload)
            .and_then(|s| s.get(id).cloned())
            .ok_or("This project's steps could not be fingerprinted.")?;
        let (sha, location, blob) = match made {
            Made::Brep(brep) => (format!("{:x}", Sha256::digest(&brep)), None, Some(brep)),
            Made::Placed { sha, location } => (sha, Some(location), None),
        };
        let mut output = json!({ "kind": "brep", "sha256": sha });
        let mut current =
            json!({ "sha256": sha, "feature_id": id, "signature": signature, "current": true });
        if let Some(location) = location {
            output["kind"] = json!("located");
            output["location"] = json!(location);
            current["location"] = json!(location);
        }
        let payload = self.payload.as_object_mut().unwrap();
        let cache = payload
            .entry("cache")
            .or_insert_with(|| json!({ "version": CACHE_VERSION, "entries": {} }));
        cache["entries"][&signature] = json!({
            "feature_id": id, "outputs": { object: output },
            "message": message, "version": CACHE_VERSION,
        });
        payload.entry("geometry").or_insert_with(|| json!({}))[object] = current;
        payload.entry("diagnostics").or_insert_with(|| json!({}))[id] =
            json!({ "state": "ok", "message": message });
        if let Some(blob) = blob {
            self.blobs.insert(sha, blob.into());
        }

        self.push_undo(label, before)
    }

    /// Makes the steps recorded since `earlier`, this model as it was before them, one Undo: one action over several
    /// parts records several steps, and each would otherwise take its own press once the file is reopened.
    pub fn group_since(&mut self, earlier: &Model, label: &str) -> Result<(), String> {
        let kept = earlier.history_len("undo");
        if self.history_len("undo") <= kept + 1 {
            return Ok(());
        }
        self.history.stack_mut("undo")?.truncate(kept);
        self.push_undo(label, earlier.document())
    }

    fn push_undo(&mut self, label: &str, before: Value) -> Result<(), String> {
        let patch = patch_over(&self.payload, &before, |key| DOCUMENT_KEYS.contains(&key));
        self.history.stack_mut("undo")?.push(Arc::new(
            json!({ "label": label, "patch": patch, "cache_keys": [] }),
        ));
        if let Some(rest) = self.history.rest.as_object_mut() {
            rest.entry("version").or_insert(json!(1));
            rest.shift_remove("redo");
        }
        self.history.redo = Some(Vec::new());
        Ok(())
    }

    /// The `.scad3` for this model: every entry of `original` kept (geometry,
    /// assets, thumbnail), the new blobs added, `model.json` replaced. An empty
    /// `original` is a project never saved.
    pub fn save(&self, original: &[u8]) -> Result<Vec<u8>, String> {
        let damaged = |e: &dyn std::fmt::Display| format!("The project could not be written: {e}");
        // A project never saved has no file to carry entries over from.
        let empty;
        let original = if original.is_empty() {
            empty = zip::ZipWriter::new(Cursor::new(Vec::new()))
                .finish()
                .map_err(|e| damaged(&e))?
                .into_inner();
            &empty
        } else {
            original
        };
        let mut source = zip::ZipArchive::new(Cursor::new(original)).map_err(|e| damaged(&e))?;
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        let mut payload = self.payload.clone();
        if let Some(history) = self.history.value() {
            payload["history"] = history;
        }
        payload["format"] = json!(crate::project::FORMAT_VERSION);
        payload["application"] = json!("SimpleCAD");
        // A moved body is held as its base's blob and a placement (`rebuild`); the file gets the body itself, as
        // SimpleCAD 0.4 saves every body.
        let mut placed = BTreeMap::new();
        if let Some(geometry) = payload["geometry"].as_object_mut() {
            for entry in geometry.values_mut() {
                let Some(placement) = crate::rebuild::location(entry) else {
                    continue;
                };
                let base = entry["sha256"].as_str().unwrap_or_default().to_owned();
                let blob = match self.blobs.get(&base) {
                    Some(blob) => blob.to_vec(),
                    None => {
                        let mut bytes = Vec::new();
                        source
                            .by_name(&format!("geometry/{base}.brep"))
                            .map_err(|e| damaged(&e))?
                            .read_to_end(&mut bytes)
                            .map_err(|e| damaged(&e))?;
                        bytes
                    }
                };
                let kernel = |e: occt::Exception| damaged(&e.what());
                let shape = occt::read_brep(&blob).map_err(kernel)?;
                let moved = occt::located(&shape, &placement).map_err(kernel)?;
                let bytes = occt::write_brep(&moved).map_err(kernel)?;
                let sha = format!("{:x}", Sha256::digest(&bytes));
                entry["sha256"] = json!(sha);
                entry.as_object_mut().expect("an entry").remove("location");
                placed.insert(sha, bytes);
            }
        }
        placed.retain(|sha, _| !self.blobs.contains_key(sha));
        out.start_file("model.json", options)
            .map_err(|e| damaged(&e))?;
        out.write_all(&serde_json::to_vec_pretty(&payload).map_err(|e| damaged(&e))?)
            .map_err(|e| damaged(&e))?;
        for i in 0..source.len() {
            let entry = source.by_index(i).map_err(|e| damaged(&e))?;
            let name = entry.name().map_err(|e| damaged(&e))?.to_string();
            // `bodies/` is format 1's geometry, now under `geometry/`.
            let replaced = name
                .strip_prefix("geometry/")
                .and_then(|name| name.strip_suffix(".brep"))
                .is_some_and(|sha| self.blobs.contains_key(sha) || placed.contains_key(sha))
                || name
                    .strip_prefix("assets/")
                    .and_then(|name| name.strip_suffix(".brep"))
                    .is_some_and(|sha| self.new_assets.contains(sha));
            if name == "model.json" || name.starts_with("bodies/") || entry.is_dir() || replaced {
                continue;
            }
            // Kept entries go across still compressed: recompressing a large project's geometry on every save,
            // autosave included, took 8 s on Atlas Box before anything had changed.
            drop(entry);
            let entry = source.by_index_raw(i).map_err(|e| damaged(&e))?;
            out.raw_copy_file(entry).map_err(|e| damaged(&e))?;
        }
        let blobs = self.blobs.iter().map(|(sha, blob)| (sha, &blob[..]));
        for (sha, blob) in blobs.chain(placed.iter().map(|(sha, bytes)| (sha, &bytes[..]))) {
            let name = format!("geometry/{sha}.brep");
            out.start_file(name, options).map_err(|e| damaged(&e))?;
            out.write_all(blob).map_err(|e| damaged(&e))?;
        }
        for sha in &self.new_assets {
            let blob = self
                .blobs
                .get(sha)
                .ok_or("This project's imported geometry is missing.")?;
            out.start_file(format!("assets/{sha}.brep"), options)
                .map_err(|e| damaged(&e))?;
            out.write_all(blob).map_err(|e| damaged(&e))?;
        }
        Ok(out.finish().map_err(|e| damaged(&e))?.into_inner())
    }
}

/// The order `apply_patch` leaves a list in when its change names none: what stays, as it was, then what is new, as
/// the change sets it. SimpleCAD 0.4 to 0.6 read a missing order the same way.
fn unordered<'a>(
    current: impl Iterator<Item = &'a str>,
    removed: impl Iterator<Item = &'a str>,
    set: impl Iterator<Item = &'a str>,
) -> Vec<&'a str> {
    let removed: HashSet<&str> = removed.collect();
    let mut order: Vec<&str> = current.filter(|id| !removed.contains(id)).collect();
    let kept: HashSet<&str> = order.iter().copied().collect();
    order.extend(set.filter(|id| !kept.contains(id)));
    order
}

/// The ids a patch names, set or removed.
fn touched(change: &Value) -> BTreeSet<String> {
    let set = change["set"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(k, _)| k.clone());
    let removed = change["remove"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str().map(String::from));
    set.chain(removed).collect()
}

/// What a face pattern's panel shows of its picks when History edits it: the arranged bodies (as JSON), the target
/// face's body (empty for the build plate) and how many contact faces and edges were picked.
fn arrangement_picks(feature: &Value, settings: &mut HashMap<String, String>) {
    let inputs = &feature["inputs"];
    let names: Vec<String> = inputs["bodies"]
        .as_array()
        .into_iter()
        .flatten()
        .map(crate::rebuild::alias)
        .collect();
    settings.insert("bodies".into(), json!(names).to_string());
    let target = inputs["target_face"]["__ref__"]["body"]
        .as_str()
        .unwrap_or_default();
    settings.insert("target_body".into(), target.into());
    for key in ["contact_faces", "boundary_edges"] {
        let count = inputs[key].as_array().map_or(0, Vec::len);
        settings.insert(key.into(), count.to_string());
    }
}

/// What an organizer step is called, and its one Undo.
const ORGANIZER: &str = "Drawer Organizer";

/// An organizer step's parts: what each is known by in the layout, and the name it has now.
fn organizer_parts(feature: &Value) -> Vec<(String, String)> {
    let names = feature["outputs"].as_array().into_iter().flatten();
    let keys = crate::organizer::parts(&feature["inputs"]).unwrap_or_default();
    keys.into_iter()
        .zip(names)
        .filter_map(|((key, _), name)| Some((key, name.as_str()?.to_owned())))
        .collect()
}

/// An organizer's layout as the plan opens it: without the parts deleted since, and each item with its part's name.
fn organizer_layout(feature: &Value) -> Value {
    let mut layout = feature["inputs"].clone();
    let names: HashMap<String, String> = organizer_parts(feature).into_iter().collect();
    let dropped = feature["dropped"].as_array();
    if let Some(items) = layout["items"].as_array_mut() {
        items.retain_mut(|item| {
            let Some(name) = item["id"].as_str().and_then(|id| names.get(id)) else {
                return true;
            };
            item["name"] = json!(name);
            !dropped.is_some_and(|dropped| dropped.iter().any(|gone| gone == name.as_str()))
        });
    }
    if dropped.is_some_and(|dropped| {
        let plates = names
            .iter()
            .filter(|(id, _)| id.starts_with(crate::organizer::PLATES));
        let (gone, kept): (Vec<_>, Vec<_>) =
            plates.partition(|(_, name)| dropped.iter().any(|gone| gone == name.as_str()));
        // Its last piece deleted, the baseplate is off; with some of it left, the next edit brings back the rest.
        kept.is_empty() && !gone.is_empty()
    }) {
        layout["baseplate"] = json!(false);
    }
    layout
}

/// `DependencyGraph.dependents`: `ids` and every step downstream of them.
/// Hand-placed joint spots: up to 64 pairs of numbers on the target face, measured from its centre.
fn read_anchors(value: &Value) -> Result<Vec<[f64; 2]>, String> {
    let error = || "A position on the face could not be read.".to_string();
    let list = value
        .as_array()
        .filter(|list| list.len() <= 64)
        .ok_or_else(error)?;
    list.iter()
        .map(|pair| {
            let number = |value: &Value| {
                value
                    .as_f64()
                    .filter(|number| number.is_finite() && number.abs() <= 1e6)
            };
            match pair.as_array().map(Vec::as_slice) {
                Some([u, v]) => number(u)
                    .zip(number(v))
                    .map(|(u, v)| [u, v])
                    .ok_or_else(error),
                _ => Err(error()),
            }
        })
        .collect()
}

fn edit_values(feature: &Value, fields: Option<&[&str]>) -> Option<HashMap<String, String>> {
    Some(
        fields?
            .iter()
            .filter_map(|key| {
                let value = match feature["inputs"].get(*key)? {
                    Value::String(text) => text.clone(),
                    Value::Number(number) => number.to_string(),
                    Value::Bool(state) => state.to_string(),
                    _ => return None,
                };
                Some(((*key).into(), value))
            })
            .collect(),
    )
}

fn shape_edit_fields(kind: &Value) -> Option<&'static [&'static str]> {
    Some(match kind.as_str()? {
        "box" | "oval" | "pill" => &["width", "depth", "height"],
        "cylinder" => &["radius", "height"],
        "sphere" => &["radius"],
        "cone" => &["bottom_radius", "top_radius", "height"],
        "torus" => &["major_radius", "minor_radius"],
        "tube" => &["outer_radius", "inner_radius", "height"],
        "wedge" => &["width", "depth", "height", "top_width"],
        "star" => &["size", "inner_ratio", "height"],
        "heart" | "lightning" => &["size", "height"],
        "cross" => &["size", "arm_width", "height"],
        "crescent" => &["size", "thickness", "height"],
        "polygon_prism" => &["sides", "across_corners", "across_flats", "height"],
        "vent_plate" => &[
            "width",
            "depth",
            "thickness",
            "across_flats",
            "wall",
            "margin",
        ],
        "accessory_rail" => &[
            "length",
            "width",
            "top_width",
            "edge_depth",
            "height",
            "slot_spacing",
            "slot_width",
            "slot_depth",
            "end_margin",
            "screw_holes",
            "screw_diameter",
        ],
        "switch_knob" => &[
            "lever_width",
            "lever_thickness",
            "socket_depth",
            "clearance",
            "width",
            "depth",
            "height",
            "ridges",
        ],
        "ornate_frame" => &[
            "photo_width",
            "photo_height",
            "border",
            "thickness",
            "relief",
            "recess",
        ],
        "scroll_corner" => &["size", "thickness", "relief", "corner"],
        "floral_corner" => &["size", "thickness", "relief", "corner"],
        "ornate_molding" => &["length", "width", "thickness", "relief", "spacing"],
        "ionic_pillar" => &["height", "diameter", "base_width", "flutes"],
        "ornate_pillar" => &[
            "height",
            "diameter",
            "base_width",
            "foot_diameter",
            "flutes",
            "relief",
        ],
        "switch_guard" => &[
            "opening_width",
            "opening_depth",
            "height",
            "wall",
            "tab_length",
            "tab_thickness",
            "hole_diameter",
        ],
        _ => return None,
    })
}

/// The settings of a body operation that History can edit; its directions stay as they were made.
fn body_edit_fields(kind: &Value) -> Option<&'static [&'static str]> {
    Some(match kind.as_str()? {
        "mirror" => &["keep"],
        "rectangular_pattern" => &["count_x", "count_y", "spacing_x", "spacing_y"],
        "circular_pattern" => &["count", "total_angle"],
        // A step from the Size panel's unlocked sides has the three factors; one in proportion has `factor` alone.
        "scale" => &["factor", "sx", "sy", "sz"],
        "boolean" => &["operation", "keep_tool"],
        "split" => &["position"],
        "draft" => &["angle"],
        // A row's own three; a face pattern's settings (edited whole, see `edit_arrangement`) are shown with them.
        "arrange" => &[
            "mode",
            "axis",
            "gap",
            "pattern",
            "spacing",
            "boundary",
            "margin",
            "rotation",
            "normal_offset",
            "contain",
            "avoid_holes",
            "avoid_bodies",
            "auto_rotate",
            "orient",
            "direction",
            "align",
            "rows",
            "columns",
            "gap_y",
            "fill",
            "distribute",
            "radius",
            "start_angle",
            "face_center",
            "inset_left",
            "inset_right",
            "inset_top",
            "inset_bottom",
            "move_x",
            "move_y",
            "move_normal",
        ],
        "section_replace" => &["u", "v", "boundary", "setback"],
        // Edited whole, from the plan (`edit_organizer`).
        "drawer_organizer" => &[],
        "threaded_connection" => &["designation", "clearance", "form", "length"],
        // Not the connector count, which decides the step's outputs.
        "clip_joint" => &[
            "size",
            "retention",
            "material",
            "clearance",
            "depth_clearance",
            "min_wall",
            "lead_in",
            "spacing",
            "edge_offset",
            // How a clip is turned from the way the seam runs.
            "rotation",
            // A peg's own sizes, when set.
            "peg_diameter",
            "peg_length",
            // A hook joint's.
            "turn",
            // A screw joint's.
            "screw",
            "screw_length",
            "counterbore",
            // A sliding joint's rails.
            "rails",
            "rail_width",
            "rail_height",
            "rail_angle",
            "rail_length",
            "stop",
        ],
        // Not its type: a pin hinge has a pin body the others do not.
        "hinge" => &[
            "clearance",
            "knuckles",
            "knuckle_od",
            "pin",
            "length",
            "axial_clearance",
            "open_max",
            "stop",
            "flip",
            "flex",
            "flex_length",
        ],
        _ => return None,
    })
}

fn face_edit_fields(kind: &Value) -> Option<&'static [&'static str]> {
    match kind.as_str()? {
        "offset_plane" => Some(&["distance"]),
        "fitted_part" => Some(&[
            "style",
            "thickness",
            "depth",
            "wall",
            "clearance",
            "clearance_preset",
        ]),
        "plane_at_angle" => Some(&["angle"]),
        "tangent_plane" => Some(&["around"]),
        "construction_point" => Some(&["x", "y", "z"]),
        "shell" => Some(&["thickness"]),
        // A Move's offsets or a Rotate's angles; its axis, order and pivot stay as made.
        "move" => Some(&["dx", "dy", "dz", "rx", "ry", "rz", "angle"]),
        "push_pull" => Some(&["distance"]),
        // A placement's settings; the faces it joins stay as picked.
        "align" => Some(&[
            "offset",
            "rotation",
            "flip",
            "horizontal",
            "vertical",
            "moving_horizontal",
            "moving_vertical",
            "horizontal_gap",
            "vertical_gap",
            "u",
            "v",
        ]),
        "resize_round" => Some(&["delta"]),
        "vent_cut" => Some(&["across_flats", "wall", "margin"]),
        "matching_thread" => Some(&["clearance", "form", "length", "left_hand", "resize"]),
        "fillet" => Some(&["radius"]),
        "chamfer" => Some(&["distance"]),
        "hole" => Some(&[
            // On a round side: the angle about its axis and the distance along it (only such holes save these).
            "around",
            "along",
            "style",
            "depth_mode",
            "diameter",
            "depth",
            "counterbore_diameter",
            "counterbore_depth",
            "countersink_diameter",
            "countersink_angle",
            "designation",
            "clearance",
            "form",
            "thread_length",
            "from_end",
            "left_hand",
            "tooth_depth",
        ]),
        "thread" => Some(&[
            "designation",
            "clearance",
            "form",
            "length",
            "from_end",
            "left_hand",
            "resize",
            "tooth_depth",
        ]),
        "text" => Some(&[
            "text",
            "font_family",
            "mode",
            "text_height",
            "depth",
            "offset_x",
            "offset_y",
            "rotation",
        ]),
        "face_texture" => Some(&[
            "pattern",
            "mode",
            "size",
            "spacing",
            "depth",
            "offset_u",
            "offset_v",
            "rotation",
            "edge_clearance",
            "hole_clearance",
            "text_clearance",
            "other_clearance",
        ]),
        _ => None,
    }
}

fn tools_key(step: &Value) -> &'static str {
    if step["inputs"]["tools"]
        .as_array()
        .is_some_and(|tools| !tools.is_empty())
    {
        "tools"
    } else {
        "tool"
    }
}

fn tool_name(value: &Value) -> Option<&str> {
    value["__body__"].as_str().or_else(|| value.as_str())
}

fn step_ids(features: &[Value]) -> HashSet<&str> {
    features.iter().filter_map(|f| f["id"].as_str()).collect()
}

/// A step bound to no step, or to one that no longer exists: it cannot rebuild as saved.
fn lost_binding(step: &Value, ids: &HashSet<&str>) -> bool {
    step["bindings"].as_object().is_some_and(|bindings| {
        bindings.values().any(|binding| {
            binding["feature_id"]
                .as_str()
                .is_some_and(|producer| producer.is_empty() || !ids.contains(producer))
        })
    })
}

/// The inputs a repair can replace: an Align's lost target face, or every lost tool of a Combine
/// (all of them together, since the step cannot rebuild while one is still missing).
fn missing_references(step: &Value, available: &HashSet<&str>) -> Vec<MissingInput> {
    let face = step["type"] == "align";
    let sources: Vec<&str> = match step["type"].as_str() {
        Some("align") => step["inputs"]["target_face"]["__ref__"]["body"]
            .as_str()
            .into_iter()
            .collect(),
        Some("boolean") => {
            let tools = &step["inputs"][tools_key(step)];
            tools
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_else(|| std::slice::from_ref(tools))
                .iter()
                .filter_map(tool_name)
                .collect()
        }
        _ => return Vec::new(),
    };
    let Some(bindings) = step["bindings"].as_object() else {
        return Vec::new();
    };
    let lost: Vec<_> = bindings
        .iter()
        .filter(|(_, binding)| {
            !binding["feature_id"]
                .as_str()
                .is_some_and(|producer| available.contains(producer))
        })
        .collect();
    // Only what a repair replaces: an Align's single target, or a Combine's tools.
    if lost.is_empty()
        || (face && lost.len() > 1)
        || lost
            .iter()
            .any(|(name, _)| !sources.contains(&name.as_str()))
    {
        return Vec::new();
    }
    lost.into_iter()
        .filter_map(|(name, binding)| {
            Some(MissingInput {
                name: name.clone(),
                object_id: binding["object_id"].as_str()?.into(),
                face,
            })
        })
        .collect()
}

fn dependents(model: &Value, ids: &BTreeSet<String>) -> BTreeSet<String> {
    if ids.is_empty() {
        return BTreeSet::new();
    }
    dependents_in(&graph(model), ids)
}

/// Each step's id and the steps it reads from.
fn graph(model: &Value) -> Vec<(String, BTreeSet<String>)> {
    model["features"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|f| {
            let id = f["id"].as_str()?;
            Some((id.to_string(), crate::signatures::upstream(f, id)))
        })
        .collect()
}

fn dependents_in(
    features: &[(String, BTreeSet<String>)],
    ids: &BTreeSet<String>,
) -> BTreeSet<String> {
    let mut found = ids.clone();
    loop {
        let before = found.len();
        for (id, upstream) in features {
            if upstream.iter().any(|u| found.contains(u)) {
                found.insert(id.clone());
            }
        }
        if found.len() == before {
            return found;
        }
    }
}

/// A placing step as a Move of its input to the same place: `step` took `from` and made `to`. None when that is
/// more than a move.
fn placement_move(
    step: &Value,
    label: &str,
    name: &str,
    object: &str,
    from: &occt::Shape,
    to: &occt::Shape,
) -> Option<Value> {
    let ([dx, dy, dz], turn) = rigid_fit(from, to)?;
    let input = &step["inputs"]["body"];
    let alias = input["__body__"].as_str().unwrap_or_default();
    let mut inputs =
        json!({ "body": input.clone(), "dx": dx, "dy": dy, "dz": dz, "pivot": [0.0, 0.0, 0.0] });
    if let Some((axis, angle)) = turn {
        inputs["axis"] = json!(axis);
        inputs["angle"] = json!(angle);
    }
    let mut bindings = Map::new();
    if let Some(binding) = step["bindings"].get(alias) {
        bindings.insert(alias.to_string(), binding.clone());
    }
    Some(json!({
        "id": step["id"], "type": "move", "name": label, "inputs": inputs, "outputs": [name],
        "output_ids": { name: object }, "bindings": bindings, "suppressed": false, "dropped": []
    }))
}

/// A translation, and a turn about the origin as a unit axis and degrees.
type RigidMotion = ([f64; 3], Option<([f64; 3], f64)>);

/// The rigid motion taking `from` onto `to`, when `to` is `from` moved: the translation, and the turn about the
/// origin as a unit axis and degrees (none when it does not turn). Their vertices, which a moved copy lists in the
/// same order, must all land within 1e-6 of the part's size.
fn rigid_fit(from: &occt::Shape, to: &occt::Shape) -> Option<RigidMotion> {
    type V = [f64; 3];
    let (r, t) = rigid_motion(from, to)?;
    let unit = |p: V| {
        let n = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
        (n > 1e-9).then(|| [p[0] / n, p[1] / n, p[2] / n])
    };
    let cos = ((r[0][0] + r[1][1] + r[2][2] - 1.0) / 2.0).clamp(-1.0, 1.0);
    let angle = cos.acos();
    if angle < 1e-12 {
        return Some((t, None));
    }
    let axis = if angle < std::f64::consts::PI - 1e-6 {
        unit([r[2][1] - r[1][2], r[0][2] - r[2][0], r[1][0] - r[0][1]])?
    } else {
        // A half turn: the axis is the column of R + I with the largest diagonal.
        let k = (0..3).max_by(|&i, &j| r[i][i].total_cmp(&r[j][j]))?;
        unit(std::array::from_fn(|i| {
            r[i][k] + if i == k { 1.0 } else { 0.0 }
        }))?
    };
    Some((t, Some((axis, angle.to_degrees()))))
}

/// A body an Undo or Redo brings back as `restored`, when that is the body on screen (`shown`) moved: the shown
/// body placed there instead (the same geometry, a new placement), so the window moves its display rather than
/// meshing and measuring the body again. 0.4.4 saved every Move's result whole, so the step before a Move brings
/// back separate geometry that is the shown body moved; on UPS Atlas's board that meshing took 1.5 s.
/// None when nothing needs placing: what comes back already shares the shown body's geometry, or is another body.
pub fn as_moved_copy(
    shown: &crate::rebuild::Shape,
    restored: &crate::rebuild::Shape,
) -> Option<crate::rebuild::Shape> {
    thread_local! {
        /// The last two bodies told apart this way, and the placement of the first in the second's own frame: it holds
        /// wherever either is moved, and Undo after Undo asks about the same two. Comparing every vertex of UPS Atlas's
        /// board took 45 ms of each.
        static LAST: std::cell::RefCell<Option<(crate::rebuild::Shape, crate::rebuild::Shape, Placement)>> =
            const { std::cell::RefCell::new(None) };
    }
    let same = |a: &occt::Shape, b: &occt::Shape| occt::shape_partner(a) == occt::shape_partner(b);
    if same(shown, restored) {
        return None;
    }
    let placement = |shape: &occt::Shape| Placement::try_from(occt::shape_location(shape)).ok();
    let to = placement(restored)?;
    let known = LAST.with_borrow(|last| {
        let (a, b, within) = last.as_ref()?;
        (same(a, shown) && same(b, restored)).then(|| placed(&to, within))
    });
    let m = match known {
        Some(m) => m,
        None => {
            let (r, t) = rigid_motion(shown, restored)?;
            let motion: Placement = std::array::from_fn(|i| match i % 4 {
                3 => t[i / 4],
                column => r[i / 4][column],
            });
            let m = placed(&motion, &placement(shown)?);
            LAST.set(Some((
                shown.clone(),
                restored.clone(),
                placed(&back(&to), &m),
            )));
            m
        }
    };
    occt::located(shown, &m).ok().map(std::rc::Rc::new)
}

/// A turn and a move, [R | t] row by row.
type Placement = [f64; 12];

/// `inner` placed by `outer`: outer · inner.
fn placed(outer: &Placement, inner: &Placement) -> Placement {
    std::array::from_fn(|i| {
        let (row, column) = (i / 4 * 4, i % 4);
        (0..3)
            .map(|k| outer[row + k] * inner[k * 4 + column])
            .sum::<f64>()
            + if column == 3 { outer[row + 3] } else { 0.0 }
    })
}

/// What undoes a placement: its turn the other way, then its move back.
fn back(p: &Placement) -> Placement {
    std::array::from_fn(|i| {
        let (row, column) = (i / 4, i % 4);
        if column < 3 {
            p[column * 4 + row]
        } else {
            -(0..3).map(|k| p[k * 4 + row] * p[k * 4 + 3]).sum::<f64>()
        }
    })
}

/// The rotation and translation taking `from` onto `to` (`to` = R · `from` + t), when `to` is `from` moved: their
/// vertices, which a moved copy lists in the same order, must all land within 1e-6 of the part's size.
fn rigid_motion(from: &occt::Shape, to: &occt::Shape) -> Option<([[f64; 3]; 3], [f64; 3])> {
    type V = [f64; 3];
    let points = |shape: &occt::Shape| -> Option<Vec<V>> {
        Some(
            occt::vertex_fingerprints(shape)
                .ok()?
                .iter()
                .map(|v| v.center)
                .collect(),
        )
    };
    let (a, b) = (points(from)?, points(to)?);
    if a.len() != b.len() || a.len() < 3 {
        return None;
    }
    let sub = |p: V, q: V| [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    let dot = |p: V, q: V| p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    let cross = |p: V, q: V| {
        [
            p[1] * q[2] - p[2] * q[1],
            p[2] * q[0] - p[0] * q[2],
            p[0] * q[1] - p[1] * q[0],
        ]
    };
    let unit = |p: V| {
        let n = dot(p, p).sqrt();
        (n > 1e-9).then(|| [p[0] / n, p[1] / n, p[2] / n])
    };
    // Three well-spread vertices: the first, the farthest from it, and the farthest from the line through both.
    let far = (1..a.len()).max_by(|&i, &j| {
        dot(sub(a[i], a[0]), sub(a[i], a[0])).total_cmp(&dot(sub(a[j], a[0]), sub(a[j], a[0])))
    })?;
    let off = |i: usize| {
        let c = cross(sub(a[far], a[0]), sub(a[i], a[0]));
        dot(c, c)
    };
    let side = (1..a.len()).max_by(|&i, &j| off(i).total_cmp(&off(j)))?;
    let frame = |p: &[V]| -> Option<[V; 3]> {
        let x = unit(sub(p[far], p[0]))?;
        let z = unit(cross(x, sub(p[side], p[0])))?;
        Some([x, cross(z, x), z])
    };
    let (fa, fb) = (frame(&a)?, frame(&b)?);
    // R = Fb · Faᵀ, with each frame's axes as its columns.
    let r: [V; 3] =
        std::array::from_fn(|i| std::array::from_fn(|j| (0..3).map(|k| fb[k][i] * fa[k][j]).sum()));
    let turn = |p: V| -> V { std::array::from_fn(|i| dot(r[i], p)) };
    let t = sub(b[0], turn(a[0]));
    let size = a
        .iter()
        .map(|p| dot(sub(*p, a[0]), sub(*p, a[0])).sqrt())
        .fold(1.0, f64::max);
    let fits = a.iter().zip(&b).all(|(p, q)| {
        let d = sub(sub(*q, turn(*p)), t);
        dot(d, d).sqrt() <= 1e-6 * size
    });
    fits.then_some((r, t))
}

/// `Feature.__init__`'s id for a new step.
fn new_feature_id() -> String {
    format!("f{}", uuid::Uuid::new_v4().simple())
}

/// `changes.make_patch`: what turns `source` into `target`, entity by entity.
pub fn make_patch(source: &Value, target: &Value) -> Value {
    patch_over(source, target, |_| true)
}

/// `make_patch` over the keys `wanted`, so a model's payload can stand for its document without being copied into one.
fn patch_over(source: &Value, target: &Value, wanted: impl Fn(&str) -> bool) -> Value {
    let empty = Map::new();
    let (old_map, new_map) = (
        source.as_object().unwrap_or(&empty),
        target.as_object().unwrap_or(&empty),
    );
    let mut keys: Vec<&String> = old_map
        .keys()
        .chain(new_map.keys())
        .filter(|key| wanted(key))
        .collect();
    keys.sort();
    keys.dedup();
    let mut patch = json!({ "values": {}, "collections": {} });
    for key in keys {
        let (old, new) = (old_map.get(key), new_map.get(key));
        if key == "retired_ids"
            && old.is_some_and(Value::is_array)
            && new.is_some_and(Value::is_array)
        {
            let set = |v: Option<&Value>| -> std::collections::BTreeSet<String> {
                v.and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|x| x.as_str().map(String::from))
                    .collect()
            };
            let (old, new) = (set(old), set(new));
            if old != new {
                patch["sets"][key] = json!({ "add": new.difference(&old).collect::<Vec<_>>(),
                                              "remove": old.difference(&new).collect::<Vec<_>>() });
            }
            continue;
        }
        if key == "counters"
            && old.is_some_and(Value::is_object)
            && new.is_some_and(Value::is_object)
        {
            let (old, new) = (
                old.unwrap().as_object().unwrap(),
                new.unwrap().as_object().unwrap(),
            );
            let changed: Map<String, Value> = new
                .iter()
                .filter(|(k, v)| old.get(*k) != Some(*v))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect();
            let removed: Vec<&String> = old.keys().filter(|k| !new.contains_key(*k)).collect();
            if !changed.is_empty() || !removed.is_empty() {
                patch["keyed"][key] = json!({ "set": changed, "remove": removed });
            }
            continue;
        }
        let Some((_, identity)) = COLLECTIONS.iter().find(|(c, _)| c == key) else {
            if old != new {
                patch["values"][key] = new.cloned().unwrap_or(Value::Null);
            }
            continue;
        };
        fn keyed<'a>(list: Option<&'a Value>, identity: &str) -> Vec<(String, &'a Value)> {
            list.and_then(Value::as_array)
                .into_iter()
                .flatten()
                .map(|v| {
                    let ident = v
                        .get(identity)
                        .or_else(|| v.get("name"))
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    (ident.to_string(), v)
                })
                .collect()
        }
        // Only what changed is copied into the patch; copying every step to compare them grew with the history.
        let (old, new) = (keyed(old, identity), keyed(new, identity));
        let old_by: BTreeMap<&String, &Value> = old.iter().map(|(k, v)| (k, *v)).collect();
        let new_ids: HashSet<&String> = new.iter().map(|(k, _)| k).collect();
        let changed: Map<String, Value> = new
            .iter()
            .filter(|(k, v)| old_by.get(k) != Some(v))
            .map(|(k, v)| (k.clone(), (*v).clone()))
            .collect();
        let removed: Vec<&String> = old
            .iter()
            .map(|(k, _)| k)
            .filter(|k| !new_ids.contains(k))
            .collect();
        // Naming the order in every patch that adds a step made a session's history, and every save of it, grow with
        // the square of its length. It is only named where the changes alone would not give it.
        let natural = unordered(
            old.iter().map(|(k, _)| k.as_str()),
            removed.iter().map(|k| k.as_str()),
            changed.keys().map(String::as_str),
        );
        let reordered = natural.into_iter().ne(new.iter().map(|(k, _)| k.as_str()));
        let order = if reordered {
            json!(new.iter().map(|(k, _)| k).collect::<Vec<_>>())
        } else {
            Value::Null
        };
        if !changed.is_empty() || !removed.is_empty() || reordered {
            patch["collections"][key] =
                json!({ "set": changed, "remove": removed, "order": order });
        }
    }
    patch
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved_model(model: &Model) -> Value {
        let saved = model.save(&[]).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(saved)).unwrap();
        let mut text = String::new();
        archive
            .by_name("model.json")
            .unwrap()
            .read_to_string(&mut text)
            .unwrap();
        serde_json::from_str(&text).unwrap()
    }

    /// Every `sha256` dropped: each app writes its own B-Rep bytes.
    fn without_shas(value: &mut Value) {
        match value {
            Value::Object(map) => {
                map.remove("sha256");
                map.values_mut().for_each(without_shas);
            }
            Value::Array(items) => items.iter_mut().for_each(without_shas),
            _ => {}
        }
    }

    /// Every saved patch's list order dropped: the Python app names it in each patch, this one only where needed
    /// (`a_patch_keeps_an_order_only_where_the_changes_alone_would_lose_it`).
    fn without_orders(saved: &mut Value) {
        for stack in ["undo", "redo"] {
            for entry in saved["history"][stack].as_array_mut().into_iter().flatten() {
                let collections = entry["patch"]["collections"].as_object_mut();
                for change in collections.into_iter().flat_map(|c| c.values_mut()) {
                    change.as_object_mut().expect("a change").remove("order");
                }
            }
        }
    }

    /// A patch names the whole order only when taking out and adding on would not give it, in both directions.
    #[test]
    fn a_patch_keeps_an_order_only_where_the_changes_alone_would_lose_it() {
        let list = |ids: &[&str]| -> Value {
            json!({ "features": ids.iter().map(|id| json!({ "id": id })).collect::<Vec<_>>() })
        };
        let ids = |model: &Model| -> Vec<String> {
            let features = model.payload["features"].as_array().unwrap();
            features
                .iter()
                .map(|f| f["id"].as_str().unwrap().to_owned())
                .collect()
        };
        for (before, after, ordered) in [
            (&["a", "b"][..], &["a", "b", "c"][..], false),
            (&["a", "b", "c"], &["a", "b"], false),
            // Taking `b` out needs no list; putting it back between the others does.
            (&["a", "b", "c"], &["a", "c"], false),
            (&["a", "c"], &["a", "b", "c"], true),
            (&["a", "b", "c"], &["c", "a", "b"], true),
            (&["a", "b"], &["x", "a", "y"], true),
        ] {
            let forward = make_patch(&list(before), &list(after));
            assert_eq!(
                !forward["collections"]["features"]["order"].is_null(),
                ordered,
                "{before:?} to {after:?}"
            );
            let mut model = Model::new(list(before));
            let back = model.inverse_patch(&forward);
            model.apply_patch(&forward);
            assert_eq!(ids(&model), after, "{before:?} to {after:?}");
            let again = model.inverse_patch(&back);
            model.apply_patch(&back);
            assert_eq!(ids(&model), before, "{after:?} back to {before:?}");
            model.apply_patch(&again);
            assert_eq!(ids(&model), after, "{before:?} to {after:?} again");
        }
    }

    /// `engine_oracles.py`: a new box, its top pulled 5 then -3 mm, the second
    /// pull undone, saved by the Python app. The history (undo and redo steps
    /// and the results they pin), geometry and diagnostics must be the same.
    #[test]
    fn an_undone_pull_saves_with_its_redo_step_as_the_python_app_does() {
        let python: Value =
            serde_json::from_str(include_str!("../tests/data/pulls_undone.json")).unwrap();
        let undo = python["history"]["undo"].as_array().unwrap();
        let box_id = undo[0]["patch"]["collections"]["features"]["remove"][0]
            .as_str()
            .unwrap();
        let first = &python["features"][1];
        let second = python["history"]["redo"][0]["patch"]["collections"]["features"]["set"]
            .as_object()
            .unwrap()
            .values()
            .next()
            .unwrap();
        let mut model = Model::new_box_as(box_id, b"box".to_vec()).unwrap();
        for (pull, brep) in [(first, b"first"), (second, b"other")] {
            model
                .push_pull_as(
                    pull["id"].as_str().unwrap(),
                    "Box",
                    pull["inputs"]["face"]["__ref__"].clone(),
                    pull["inputs"]["distance"].as_str().unwrap(),
                    brep.to_vec(),
                )
                .unwrap();
        }
        model.undo().unwrap();
        let mut rust = saved_model(&model);
        let mut expected = python.clone();
        expected["history"].as_object_mut().unwrap().remove("limit");
        without_shas(&mut rust);
        without_shas(&mut expected);
        without_orders(&mut rust);
        without_orders(&mut expected);
        assert_eq!(rust["history"], expected["history"]);
        assert_eq!(rust, expected);
        // The body shows the first pull's result again.
        let object = first["output_ids"]["Box"].as_str().unwrap();
        assert_eq!(
            model.payload["geometry"][object]["sha256"],
            json!(format!("{:x}", Sha256::digest(b"first")))
        );
    }

    /// `legacy-python:scripts/engine_oracles.py` `new_box`: what the Python app saves for a
    /// new project with one box. Only the box's B-Rep, written by each app's
    /// own OCCT, may differ.
    #[test]
    fn a_new_box_is_the_python_apps() {
        let python: Value =
            serde_json::from_str(include_str!("../tests/data/new_box.json")).unwrap();
        let id = python["features"][0]["id"].as_str().unwrap();
        let model = Model::new_box_as(id, b"the box".to_vec()).unwrap();
        let mut rust = saved_model(&model);
        let mut expected = python.clone();
        without_shas(&mut rust);
        without_shas(&mut expected);
        without_orders(&mut rust);
        without_orders(&mut expected);
        // The undo depth is the user's preference in the Python app.
        expected["history"].as_object_mut().unwrap().remove("limit");
        assert_eq!(rust, expected);
    }
}
