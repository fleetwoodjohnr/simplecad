//! Copying parts (SimpleCAD 0.4's model clipboard): the chosen parts and groups with the history that made them, as a
//! small project of their own, which pasting imports (`project_import.rs`) with names and IDs of its own.

use super::{Model, new_feature_id};
use crate::params::dependencies;
use crate::project::{CACHE_VERSION, FORMAT_VERSION};
use crate::rebuild::Shape;
use crate::signatures::signatures;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Cursor, Write};

const UNREADABLE: &str = "These parts couldn't be copied: the project's history couldn't be read.";

/// What copying made: a project holding the parts, and those among them copied as solids, without their history.
pub struct Copied {
    pub project: Vec<u8>,
    pub solid: Vec<String>,
}

/// The steps a step's inputs read: the steps its bindings and references name.
fn reads(value: &Value, found: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            if let Some(Value::String(id)) = map.get("feature_id") {
                found.push(id.clone());
            }
            map.values().for_each(|value| reads(value, found));
        }
        Value::Array(list) => list.iter().for_each(|value| reads(value, found)),
        _ => {}
    }
}

/// The named values any text in `value` uses.
fn names_in(value: &Value, found: &mut BTreeSet<String>) {
    match value {
        Value::String(text) => found.extend(dependencies(text)),
        Value::Object(map) => map.values().for_each(|value| names_in(value, found)),
        Value::Array(list) => list.iter().for_each(|value| names_in(value, found)),
        _ => {}
    }
}

impl Model {
    /// The chosen parts and groups (by name), with the steps that made them, those steps' saved results, the named
    /// values and imported files they use, and each part's shape as shown, saved as a project. A part with a step
    /// waiting to be repaired couldn't be moved where it's pasted, so it comes as the solid it shows.
    pub fn copy_parts(
        &self,
        items: &[String],
        original: &[u8],
        shown: &HashMap<String, Shape>,
    ) -> Result<Copied, String> {
        // Groups open into what they hold, and come along.
        let held: HashMap<String, Vec<String>> = self.groups().into_iter().collect();
        let mut wanted: HashSet<String> = HashSet::new();
        let mut groups: HashSet<String> = HashSet::new();
        let mut pending: Vec<String> = items.to_vec();
        while let Some(item) = pending.pop() {
            if let Some(members) = held.get(&item) {
                if groups.insert(item) {
                    pending.extend(members.iter().cloned());
                }
            } else if self
                .list("bodies")
                .iter()
                .any(|body| body["name"] == item.as_str())
            {
                wanted.insert(item);
            } else {
                return Err(format!("There's no part or group called {item}."));
            }
        }
        // A group whose every part is chosen comes too.
        let all_chosen = |group: &str| {
            let mut leaves = Vec::new();
            let mut open = vec![group];
            while let Some(name) = open.pop() {
                match held.get(name) {
                    Some(members) => open.extend(members.iter().map(String::as_str)),
                    None => leaves.push(name),
                }
            }
            !leaves.is_empty() && leaves.iter().all(|leaf| wanted.contains(*leaf))
        };
        groups.extend(held.keys().filter(|name| all_chosen(name)).cloned());
        let mut bodies: Vec<Value> = self
            .list("bodies")
            .iter()
            .filter(|body| {
                body["name"]
                    .as_str()
                    .is_some_and(|name| wanted.contains(name))
            })
            .cloned()
            .collect();
        if bodies.is_empty() {
            return Err("Choose parts to copy.".into());
        }

        // Each part's shape as it's shown now.
        let mut shapes: Vec<(Vec<u8>, String)> = Vec::new();
        for body in &bodies {
            let name = body["name"].as_str().unwrap_or("A part");
            let shape = body["id"]
                .as_str()
                .and_then(|id| shown.get(id))
                .ok_or_else(|| format!("{name} has no shape to copy. Repair it first."))?;
            let brep = occt::write_brep(shape).map_err(|error| error.what().to_owned())?;
            let sha = format!("{:x}", Sha256::digest(&brep));
            shapes.push((brep, sha));
        }

        // The parts that come as solids get one step each, importing their shape.
        let mut solid = Vec::new();
        let mut steps: Vec<Value> = Vec::new();
        let mut from_history = Vec::new();
        for (body, (_, sha)) in bodies.iter_mut().zip(&shapes) {
            let name = body["name"].as_str().ok_or(UNREADABLE)?.to_owned();
            if self.editable(&name).is_ok() {
                from_history.extend(body["producer"].as_str().map(String::from));
                continue;
            }
            let id = new_feature_id();
            let object = crate::graph::output_id(&id, &name);
            steps.push(json!({
                "id": id, "type": "embedded_import", "name": name,
                "inputs": { "asset": sha, "dx": 0.0, "dy": 0.0, "dz": 0.0 }, "outputs": [name],
                "output_ids": { &name: object }, "bindings": {}, "suppressed": false, "dropped": [],
            }));
            body["id"] = json!(object);
            body["producer"] = json!(id);
            solid.push(name);
        }

        // The steps that made the others: each part's last step, then everything it and its inputs read.
        let features = self.list("features");
        let by_id: HashMap<&str, &Value> = features
            .iter()
            .filter_map(|step| Some((step["id"].as_str()?, step)))
            .collect();
        let mut needed: HashSet<&str> = HashSet::new();
        let mut pending = from_history;
        while let Some(id) = pending.pop() {
            let Some((&id, step)) = by_id.get_key_value(id.as_str()) else {
                continue;
            };
            if needed.insert(id) {
                reads(&step["bindings"], &mut pending);
                reads(&step["inputs"], &mut pending);
            }
        }
        steps.extend(
            features
                .iter()
                .filter(|step| step["id"].as_str().is_some_and(|id| needed.contains(id)))
                .cloned(),
        );

        // An organizer's other parts stay behind: left in its step, its plan would bring them back.
        let (mut organizers, others): (Vec<_>, Vec<_>) = steps
            .iter_mut()
            .partition(|step| step["type"] == "drawer_organizer");
        if !organizers.is_empty() {
            let used = json!([bodies, others]).to_string();
            for step in &mut organizers {
                let left: Vec<Value> = step["output_ids"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter(|(_, id)| !id.as_str().is_some_and(|id| used.contains(id)))
                    .map(|(name, _)| json!(name))
                    .collect();
                step["dropped"] = json!(left);
            }
        }

        let parameters = self.list("parameters");
        let mut used = BTreeSet::new();
        steps
            .iter()
            .for_each(|step| names_in(&step["inputs"], &mut used));
        loop {
            let before = used.len();
            for parameter in &parameters {
                if parameter["name"]
                    .as_str()
                    .is_some_and(|name| used.contains(name))
                {
                    names_in(&parameter["expression"], &mut used);
                }
            }
            if used.len() == before {
                break;
            }
        }
        let parameters: Vec<Value> = parameters
            .iter()
            .filter(|parameter| {
                parameter["name"]
                    .as_str()
                    .is_some_and(|name| used.contains(name))
            })
            .cloned()
            .collect();

        let mut payload = json!({
            "format": FORMAT_VERSION, "application": "SimpleCAD",
            "title": "Copied parts", "counters": {}, "retired_ids": [], "parameters": parameters,
            "features": steps, "bodies": bodies, "metadata": {}, "assets": [],
            "groups": self.list("groups").iter()
                .filter(|group| group["name"].as_str().is_some_and(|name| groups.contains(name)))
                .collect::<Vec<_>>(),
        });

        let mut files = Files {
            model: self,
            archive: if original.is_empty() {
                None
            } else {
                Some(zip::ZipArchive::new(Cursor::new(original)).map_err(|_| UNREADABLE)?)
            },
            // The parts' shapes, new with this copy: their geometry, and what a solid part imports.
            fresh: shapes
                .iter()
                .flat_map(|(brep, sha)| {
                    ["geometry", "assets"]
                        .map(|folder| (format!("{folder}/{sha}.brep"), brep.clone()))
                })
                .collect(),
        };
        // The files the copy holds: each one's name in it, and its hash.
        let mut holds = BTreeSet::new();
        // Imported files the steps need.
        let mut assets = BTreeSet::new();
        for step in &steps {
            let of_step: Vec<&Value> = match step["type"].as_str() {
                Some("embedded_import") => step["inputs"].get("asset").into_iter().collect(),
                Some("kept") => step["inputs"]["assets"]
                    .as_object()
                    .map(|assets| assets.values().collect())
                    .unwrap_or_default(),
                _ => Vec::new(),
            };
            for sha in of_step.into_iter().filter_map(Value::as_str) {
                let file = format!("assets/{sha}.brep");
                if !files.has(&file, sha) {
                    return Err(
                        "These parts couldn't be copied: an imported file is missing from the project.".into(),
                    );
                }
                holds.insert((file, sha.to_owned()));
                assets.insert(sha.to_owned());
            }
        }
        payload["assets"] = json!(assets);

        // Each step's saved result goes along, so pasting never has to make it again.
        let was = signatures(&self.payload).ok_or(UNREADABLE)?;
        let now = signatures(&payload).ok_or(UNREADABLE)?;
        let saved = &self.payload["cache"]["entries"];
        let mut entries = Map::new();
        let mut diagnostics = Map::new();
        for step in &steps {
            let id = step["id"].as_str().ok_or(UNREADABLE)?;
            if let Some(state) = self.payload["diagnostics"].get(id) {
                diagnostics.insert(id.into(), state.clone());
            }
            let (Some(old), Some(new)) = (was.get(id), now.get(id)) else {
                continue;
            };
            let entry = &saved[old.as_str()];
            if entry["version"] != CACHE_VERSION || entry["feature_id"] != id {
                continue;
            }
            let results: Vec<(String, String)> = entry["outputs"]
                .as_object()
                .into_iter()
                .flat_map(|outputs| outputs.values())
                .filter_map(|output| output["sha256"].as_str())
                .map(|sha| (format!("geometry/{sha}.brep"), sha.to_owned()))
                .collect();
            if results.iter().all(|(file, sha)| files.has(file, sha)) {
                holds.extend(results);
                entries.insert(new.clone(), entry.clone());
            }
        }
        payload["cache"] = json!({ "version": CACHE_VERSION, "entries": entries });
        payload["diagnostics"] = Value::Object(diagnostics);

        let mut geometry = Map::new();
        for (body, (_, sha)) in payload["bodies"]
            .as_array()
            .ok_or(UNREADABLE)?
            .iter()
            .zip(&shapes)
        {
            let (Some(id), Some(producer)) = (body["id"].as_str(), body["producer"].as_str())
            else {
                return Err(UNREADABLE.into());
            };
            holds.insert((format!("geometry/{sha}.brep"), sha.clone()));
            geometry.insert(
                id.into(),
                json!({ "sha256": sha, "feature_id": producer, "signature": now.get(producer), "current": true }),
            );
        }
        payload["geometry"] = Value::Object(geometry);

        Ok(Copied {
            project: files.write(&payload, &holds)?,
            solid,
        })
    }
}

/// The files a copy can hold: its parts' new shapes, those added to the project since it was opened, and those in the
/// file it was opened from, which go across still compressed (recompressing Atlas Box's geometry took 8 s).
struct Files<'a> {
    model: &'a Model,
    archive: Option<zip::ZipArchive<Cursor<&'a [u8]>>>,
    fresh: BTreeMap<String, Vec<u8>>,
}

impl Files<'_> {
    fn has(&self, file: &str, sha: &str) -> bool {
        self.fresh.contains_key(file)
            || self.model.blobs.contains_key(sha)
            || self
                .archive
                .as_ref()
                .is_some_and(|archive| archive.index_for_name(file).is_some())
    }

    fn write(
        &mut self,
        payload: &Value,
        holds: &BTreeSet<(String, String)>,
    ) -> Result<Vec<u8>, String> {
        let failed =
            |error: &dyn std::fmt::Display| format!("These parts couldn't be copied: {error}");
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        out.start_file("model.json", options)
            .map_err(|e| failed(&e))?;
        out.write_all(&serde_json::to_vec(payload).map_err(|e| failed(&e))?)
            .map_err(|e| failed(&e))?;
        for (file, sha) in holds {
            let memory = self
                .fresh
                .get(file)
                .map(Vec::as_slice)
                .or_else(|| self.model.blobs.get(sha).map(|blob| &blob[..]));
            if let Some(bytes) = memory {
                out.start_file(file.as_str(), options)
                    .map_err(|e| failed(&e))?;
                out.write_all(bytes).map_err(|e| failed(&e))?;
                continue;
            }
            let archive = self.archive.as_mut().ok_or(UNREADABLE)?;
            let index = archive.index_for_name(file).ok_or(UNREADABLE)?;
            let entry = archive.by_index_raw(index).map_err(|e| failed(&e))?;
            out.raw_copy_file(entry).map_err(|e| failed(&e))?;
        }
        Ok(out.finish().map_err(|e| failed(&e))?.into_inner())
    }
}
