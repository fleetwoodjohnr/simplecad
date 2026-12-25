//! Deleting something other steps use. The delete is tried on a copy: each step it would leave needing repair either
//! goes too, or keeps what it built. Nothing is left broken, so the rebuild's fallback to the last good model has
//! nothing to restore, and a deleted part stays gone. `Model::delete_bodies` (as SimpleCAD 0.4 deletes) is the first
//! pass of this.

use super::*;
use crate::rebuild::{Report, Shape};

/// What to do with the steps that use what is being deleted.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Dependents {
    /// They go too, and so does anything that then needs them.
    Delete,
    /// What they built stays as it is, no longer linked to the steps that made it.
    Keep,
}

/// What a delete takes.
#[derive(Clone, Copy, Debug)]
pub enum Removal<'a> {
    /// Bodies, with the group holding them when a group is deleted.
    Bodies(&'a [String], Option<&'a str>),
    /// One History step.
    Step(&'a str),
}

/// What one choice does besides the delete itself, by name.
#[derive(Debug, Default, PartialEq)]
pub struct Consequences {
    /// Other History steps that go.
    pub steps: Vec<String>,
    /// Parts that go too.
    pub deleted: Vec<String>,
    /// Parts that come back: ones a step that goes had used up.
    pub restored: Vec<String>,
    /// Parts that stay, in a new shape or place.
    pub changed: Vec<String>,
    /// Parts that stay as they are, cut from the steps that made them.
    pub kept: Vec<String>,
}

pub struct DeletePlan {
    /// The steps that use what is being deleted.
    pub users: Vec<String>,
    pub delete: Choice,
    /// With users to keep the shapes of: that choice, or why it cannot be done.
    pub keep: Option<Result<Choice, String>>,
}

/// One choice, already carried out on a copy: what it does, and the model and rebuild it leaves. Taking it costs
/// nothing more, which on a large project saves seconds.
pub struct Choice {
    pub does: Consequences,
    pub model: Model,
    pub report: Report,
}

/// How a model stood before a delete, so what the delete breaks can be told from what already was.
struct Standing {
    /// `lost_steps`.
    lost: HashSet<String>,
    /// `unfed`.
    unfed: HashSet<String>,
}

impl Standing {
    fn of(model: &Model) -> Self {
        Self {
            lost: model.lost_steps(model.order()).into_iter().collect(),
            unfed: model.unfed().into_iter().collect(),
        }
    }
}

struct Taken {
    model: Model,
    retired: BTreeSet<String>,
    changed: BTreeSet<String>,
    /// The deleted parts' object ids.
    gone: HashSet<String>,
}

impl Model {
    /// The steps that use what `removal` takes, found without a rebuild, which takes seconds on a large project.
    /// `None`: the delete rebuilds nothing, so nothing can use it. None named: steps that stay would run again, and
    /// only running them (`delete_choice`) tells whether they still build.
    pub fn delete_users(&self, removal: Removal<'_>) -> Result<Option<Vec<String>>, String> {
        let before = Standing::of(self);
        let taken = self.take(removal)?;
        let unsound = taken.model.unsound(&before, &taken.gone);
        if !unsound.is_empty() {
            return Ok(Some(self.direct_users(
                &unsound,
                &taken.retired,
                &taken.gone,
            )));
        }
        let reruns = super::dependents(&taken.model.payload, &taken.changed)
            .iter()
            .any(|id| taken.model.recipe(id).is_ok());
        Ok(reruns.then(Vec::new))
    }

    /// The steps that use what `removal` takes, and what each choice would do: `delete_users`, then `delete_choice`
    /// for each. A plan with no users has nothing to ask, and its `delete` is ready to take. This model is not changed.
    pub fn delete_plan(
        &self,
        removal: Removal<'_>,
        original: &[u8],
        shown: &HashMap<String, Shape>,
    ) -> Result<Option<DeletePlan>, String> {
        if self.delete_users(removal)?.is_none() {
            return Ok(None);
        }
        let (users, delete) = self.delete_choice(removal, Dependents::Delete, original, shown)?;
        let keep = (!users.is_empty()).then(|| {
            self.delete_choice(removal, Dependents::Keep, original, shown)
                .map(|(_, choice)| choice)
        });
        Ok(Some(DeletePlan {
            users,
            delete,
            keep,
        }))
    }

    /// Deletes, doing `dependents` with the steps that use what goes. All of it is one Undo, and nothing changes
    /// unless all of it succeeds.
    pub fn delete(
        &mut self,
        removal: Removal<'_>,
        dependents: Dependents,
        original: &[u8],
        shown: &HashMap<String, Shape>,
    ) -> Result<Report, String> {
        let (_, choice) = self.delete_choice(removal, dependents, original, shown)?;
        *self = choice.model;
        Ok(choice.report)
    }

    /// The delete on its own, as SimpleCAD 0.4's, on a copy of this model, with nothing rebuilt yet.
    fn take(&self, removal: Removal<'_>) -> Result<Taken, String> {
        let mut model = self.clone();
        let (mut retired, mut changed) = (BTreeSet::new(), BTreeSet::new());
        // The parts the user deletes, by name and by object id.
        let (mut names, mut group) = (&[][..], None);
        match removal {
            Removal::Bodies(bodies, from) => {
                if bodies.is_empty() {
                    return Err("Select a body to delete.".into());
                }
                (names, group) = (bodies, from);
                for name in bodies {
                    model.retire_body(name, &mut retired, &mut changed);
                }
            }
            Removal::Step(id) => {
                model.recipe(id)?;
                model.remove_step(id, &mut retired, &mut changed);
            }
        }
        let gone: HashSet<String> = self
            .parts()
            .into_iter()
            .filter(|(_, name)| names.contains(name))
            .map(|(object, _)| object)
            .collect();
        if !names.is_empty() {
            let forgotten: HashSet<&str> = names.iter().map(String::as_str).chain(group).collect();
            let groups = model.groups_mut();
            groups.retain(|entry| Some(entry["name"].as_str().unwrap_or_default()) != group);
            for entry in groups.iter_mut() {
                if let Some(members) = entry["members"].as_array_mut() {
                    members
                        .retain(|member| !member.as_str().is_some_and(|m| forgotten.contains(m)));
                }
            }
        }
        changed.extend(retired.iter().cloned());
        Ok(Taken {
            model,
            retired,
            changed,
            gone,
        })
    }

    /// The steps that use what `removal` takes, and one choice carried out on a copy of this model.
    pub fn delete_choice(
        &self,
        removal: Removal<'_>,
        dependents: Dependents,
        original: &[u8],
        shown: &HashMap<String, Shape>,
    ) -> Result<(Vec<String>, Choice), String> {
        let before = Standing::of(self);
        let parts_before = self.parts();
        let Taken {
            mut model,
            mut retired,
            mut changed,
            gone,
        } = self.take(removal)?;
        // The steps the delete itself takes; any other that goes is a consequence to tell the user about.
        let own = retired.clone();

        let mut users: Option<Vec<String>> = None;
        let mut kept: BTreeSet<String> = BTreeSet::new();
        // Each turn removes or keeps one step, so there are never more turns than steps.
        let mut turns = self.order().len() + 1;
        let mut settle = |model: &mut Model,
                          broken: &[String],
                          retired: &mut BTreeSet<String>,
                          changed: &mut BTreeSet<String>,
                          kept: &mut BTreeSet<String>|
         -> Result<(), String> {
            turns = turns.checked_sub(1).ok_or(
                "The steps using this could not be sorted out. Delete the last of them first.",
            )?;
            match dependents {
                Dependents::Delete => model.remove_step(&broken[0], retired, changed),
                Dependents::Keep => {
                    // A step that makes a part first: keeping it can free the sketch or plane it used, which can then
                    // simply go.
                    let id = broken
                        .iter()
                        .find(|id| !model.parts_written(id).is_empty())
                        .unwrap_or(&broken[0]);
                    let broken_already = before.lost.contains(id);
                    if model.keep_step(
                        id,
                        self,
                        original,
                        shown,
                        broken_already,
                        retired,
                        changed,
                    )? {
                        kept.insert(id.clone());
                    }
                }
            }
            Ok(())
        };
        let report = loop {
            // First the steps that cannot build whatever happens, an input of theirs being gone: found without
            // rebuilding, which on a large project takes seconds.
            loop {
                let unsound = model.unsound(&before, &gone);
                if unsound.is_empty() {
                    break;
                }
                users.get_or_insert_with(|| self.direct_users(&unsound, &own, &gone));
                settle(&mut model, &unsound, &mut retired, &mut changed, &mut kept)?;
            }
            // Then whatever only building shows.
            let stale = super::dependents(&model.payload, &changed);
            // A rebuild writes a note only for the steps it runs: one it did not reach would keep saying it failed,
            // and be removed as if it were broken. Notes from before the delete stay.
            model.forget_notes(stale.iter().filter(|id| !before.lost.contains(*id)));
            let report = crate::rebuild::rebuild(&mut model, original, shown, &stale)?;
            changed.clear();
            let broken = model.broken(&before.lost, &gone);
            if broken.is_empty() {
                break report;
            }
            users.get_or_insert_with(|| self.direct_users(&broken, &own, &gone));
            settle(&mut model, &broken, &mut retired, &mut changed, &mut kept)?;
        };

        // What must hold, whatever happened above. Anything else is an error, and the model stays as it was.
        let after: BTreeMap<&str, &crate::rebuild::Body> = report
            .bodies
            .iter()
            .map(|body| (body.id.as_str(), body))
            .collect();
        if let Some(object) = gone
            .iter()
            .find(|object| after.contains_key(object.as_str()))
        {
            return Err(format!(
                "\"{}\" could not be deleted: another step still shows it.",
                after[object.as_str()].name
            ));
        }
        let mut consequences = Consequences::default();
        for (object, name) in &parts_before {
            if gone.contains(object) {
                continue;
            }
            let Some(body) = after.get(object.as_str()) else {
                consequences.deleted.push(name.clone());
                continue;
            };
            // The same saved geometry is the same part: measuring a large one again takes seconds.
            let saved = |model: &Model| {
                let entry = &model.payload["geometry"][object.as_str()];
                (entry["sha256"].clone(), entry["location"].clone())
            };
            if saved(self) == saved(&model) && !saved(self).0.is_null() {
                continue;
            }
            let before = shown
                .get(object)
                .cloned()
                .or_else(|| self.saved_part(object, original));
            if let (Some(before), Some(now)) = (before, &body.shape)
                && !same_shape(&before, now)
            {
                consequences.changed.push(name.clone());
            }
        }
        consequences.restored = report
            .bodies
            .iter()
            .filter(|body| !parts_before.iter().any(|(object, _)| *object == body.id))
            .map(|body| body.name.clone())
            .collect();
        consequences.kept = kept
            .iter()
            .flat_map(|id| model.parts_written(id))
            .map(|(name, _)| name)
            .collect();
        consequences.kept.sort();
        consequences.steps = self
            .order()
            .iter()
            .filter_map(|step| step["id"].as_str())
            .filter(|id| !own.contains(*id) && model.recipe(id).is_err())
            .map(|id| self.step_name(id))
            .collect();
        if dependents == Dependents::Keep {
            // Keeping means no part moves or goes. (Deleting one step does change the parts that step shaped.)
            let lost = match removal {
                // A part no step makes any more was deleted before: only a broken step's fallback still showed it.
                Removal::Bodies(..) => consequences
                    .deleted
                    .iter()
                    .find(|name| !self.is_ghost(name))
                    .or(consequences.changed.first()),
                Removal::Step(_) => consequences
                    .changed
                    .iter()
                    .find(|name| consequences.kept.contains(name)),
            };
            if let Some(name) = lost {
                return Err(format!("\"{name}\" can't be kept exactly as it is."));
            }
        }

        model.note_retired(&retired);
        model.prune_groups();
        model.push_undo("Delete", self.document())?;
        let choice = Choice {
            does: consequences,
            model,
            report,
        };
        Ok((users.unwrap_or_default(), choice))
    }

    /// Drops what the last rebuild said about these steps (`diagnostics`).
    fn forget_notes<'a>(&mut self, ids: impl IntoIterator<Item = &'a String>) {
        if let Some(notes) = self.payload["diagnostics"].as_object_mut() {
            for id in ids {
                notes.shift_remove(id);
            }
        }
    }

    /// The parts the model lists, as object id and name.
    fn parts(&self) -> Vec<(String, String)> {
        self.payload["bodies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|body| {
                Some((
                    body["id"].as_str()?.to_string(),
                    body["name"].as_str()?.to_string(),
                ))
            })
            .collect()
    }

    /// Whether no step makes the part called `name` any more: it was deleted, and only the fallback of a step that
    /// could not rebuild still lists it.
    fn is_ghost(&self, name: &str) -> bool {
        !self.order().iter().any(|step| writes(step, name, None))
    }

    /// The part `object` as its latest step saved it.
    fn saved_part(&self, object: &str, original: &[u8]) -> Option<Shape> {
        let producer = self.payload["bodies"]
            .as_array()?
            .iter()
            .find(|body| body["id"] == object)?["producer"]
            .as_str()?;
        crate::rebuild::saved_output(self, original, producer, object)
    }

    fn step_name(&self, id: &str) -> String {
        self.order()
            .iter()
            .find(|step| step["id"] == id)
            .and_then(|step| step["name"].as_str())
            .unwrap_or_default()
            .to_string()
    }

    /// The parts step `id` writes, as name and object id: not its sketches or planes, nor what was deleted from it.
    fn parts_written(&self, id: &str) -> Vec<(String, String)> {
        let Some(step) = self.order().iter().find(|step| step["id"] == id) else {
            return Vec::new();
        };
        step["outputs"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter(|name| !name.starts_with("__") && writes(step, name, None))
            .filter_map(|name| Some((name.to_string(), step["output_ids"][name].as_str()?.into())))
            .collect()
    }

    /// Of the `broken` steps, the names of those that use what is deleted themselves, rather than only following
    /// one that does.
    fn direct_users(
        &self,
        broken: &[String],
        own: &BTreeSet<String>,
        gone: &HashSet<String>,
    ) -> Vec<String> {
        let direct: Vec<String> = self
            .order()
            .iter()
            .filter_map(|step| {
                let id = step["id"].as_str()?;
                (broken.iter().any(|b| b == id)
                    && (crate::signatures::upstream(step, id)
                        .iter()
                        .any(|source| own.contains(source))
                        || reads(step, gone)))
                .then(|| self.step_name(id))
            })
            .collect();
        if direct.is_empty() {
            broken.iter().map(|id| self.step_name(id)).collect()
        } else {
            direct
        }
    }

    /// The steps, in History order, with an input that is gone: bound to a step that is not there, or to a part its
    /// step no longer writes. Any rebuild of them fails.
    fn unfed(&self) -> Vec<String> {
        let mut written: HashMap<&str, HashSet<&str>> = HashMap::new();
        for step in self.order() {
            let parts = written
                .entry(step["id"].as_str().unwrap_or_default())
                .or_default();
            for (name, object) in step["output_ids"].as_object().into_iter().flatten() {
                let dropped = step["dropped"]
                    .as_array()
                    .is_some_and(|dropped| dropped.iter().any(|entry| entry == name));
                if !dropped && let Some(object) = object.as_str() {
                    parts.insert(object);
                }
            }
        }
        self.order()
            .iter()
            .filter(|step| {
                step["bindings"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .any(|(_, binding)| {
                        let from = binding["feature_id"].as_str().unwrap_or_default();
                        let object = binding["object_id"].as_str().unwrap_or_default();
                        !written
                            .get(from)
                            .is_some_and(|parts| parts.contains(object))
                    })
            })
            .filter_map(|step| step["id"].as_str().map(String::from))
            .collect()
    }

    /// The steps known broken without a rebuild: those this delete has left without an input, and any older broken
    /// one that reads or writes what is deleted.
    fn unsound(&self, before: &Standing, gone: &HashSet<String>) -> Vec<String> {
        let unfed: HashSet<String> = self.unfed().into_iter().collect();
        self.order()
            .iter()
            .filter(|step| {
                let id = step["id"].as_str().unwrap_or_default();
                if before.lost.contains(id) || before.unfed.contains(id) {
                    touches(step, gone)
                } else {
                    unfed.contains(id)
                }
            })
            .filter_map(|step| step["id"].as_str().map(String::from))
            .collect()
    }

    /// The steps, in History order, that this delete leaves needing repair: those that were building before it, and
    /// any older broken one that reads or writes what is deleted, as its fallback would show that again.
    fn broken(&self, lost_before: &HashSet<String>, gone: &HashSet<String>) -> Vec<String> {
        let order = self.order();
        self.lost_steps(order)
            .into_iter()
            .filter(|id| {
                if !lost_before.contains(id) {
                    return true;
                }
                order
                    .iter()
                    .find(|step| step["id"] == id.as_str())
                    .is_some_and(|step| touches(step, gone))
            })
            .collect()
    }

    /// Removes one step. A later step that read a part from it reads that part as it was before, when an earlier step
    /// made it; one this step created has nothing to read, and needs repair.
    fn remove_step(
        &mut self,
        id: &str,
        retired: &mut BTreeSet<String>,
        changed: &mut BTreeSet<String>,
    ) {
        let Some(features) = self.payload["features"].as_array_mut() else {
            return;
        };
        let Some(at) = features.iter().position(|step| step["id"] == id) else {
            return;
        };
        let step = features.remove(at);
        let mut earlier: HashMap<(&str, String), String> = HashMap::new();
        for (name, object) in step["output_ids"].as_object().into_iter().flatten() {
            let Some(object) = object.as_str() else {
                continue;
            };
            let writer = features[..at]
                .iter()
                .rev()
                .find(|before| writes(before, name, Some(object)))
                .and_then(|before| before["id"].as_str());
            if let Some(writer) = writer {
                earlier.insert(("object_id", object.to_string()), writer.to_string());
                earlier.insert(("body", name.clone()), writer.to_string());
            }
        }
        for later in &mut features[at..] {
            if reread(later, id, &earlier)
                && let Some(later) = later["id"].as_str()
            {
                changed.insert(later.to_string());
            }
        }
        retired.insert(id.to_string());
        changed.insert(id.to_string());
    }

    /// Keeps what step `id` built in `before`, the model as it was before this delete, under the same step id and
    /// part ids, so the steps after it read it as before. A step broken already, or following a broken one, has no
    /// result of its own: its parts are kept as they are on screen (`shown`), which the delete's own check then
    /// holds them to. A step with no part to keep, or a suppressed one, goes instead, and this returns false.
    #[allow(clippy::too_many_arguments)]
    fn keep_step(
        &mut self,
        id: &str,
        before: &Model,
        original: &[u8],
        shown: &HashMap<String, Shape>,
        broken_already: bool,
        retired: &mut BTreeSet<String>,
        changed: &mut BTreeSet<String>,
    ) -> Result<bool, String> {
        let (position, step) = self.recipe(id)?;
        let written = self.parts_written(id);
        if written.is_empty() || step["suppressed"] == true {
            self.remove_step(id, retired, changed);
            return Ok(false);
        }
        let name = step["name"].as_str().unwrap_or("Step");
        let own = if broken_already {
            None
        } else {
            crate::rebuild::step_outputs(before, original, id).ok()
        };
        let built = own.unwrap_or_else(|| {
            written
                .iter()
                .filter_map(|(part, object)| Some((part.clone(), shown.get(object)?.clone())))
                .collect()
        });
        let label = kept_label(name);
        let placed = match &written[..] {
            [(part, object)] if step["type"] == "align" => {
                self.placement_kept_as_move(&step, &label, part, object, before, original, &built)
            }
            _ => None,
        };
        let replacement = match placed {
            Some(moved) => moved,
            None => self.kept_step(id, &label, &written, &built)?,
        };
        self.payload["features"][position] = replacement;
        self.forget_notes([&id.to_string()]);
        changed.insert(id.to_string());
        self.retire_used_up(&step, &written, retired, changed);
        Ok(true)
    }

    /// Step `id` as one that only holds `shapes`, the parts it writes, saved with the project.
    fn kept_step(
        &mut self,
        id: &str,
        label: &str,
        written: &[(String, String)],
        shapes: &BTreeMap<String, Shape>,
    ) -> Result<Value, String> {
        let mut assets = Map::new();
        let mut outputs = Map::new();
        for (part, object) in written {
            let shape = shapes
                .get(part)
                .ok_or_else(|| format!("\"{part}\" has no shape to keep."))?;
            let brep = occt::write_brep(shape).map_err(|e| e.what().to_string())?;
            assets.insert(part.clone(), json!(self.add_asset(&brep)?));
            outputs.insert(part.clone(), json!(object));
        }
        Ok(json!({
            "id": id, "type": "kept", "name": label, "inputs": { "assets": assets },
            "outputs": written.iter().map(|(part, _)| part).collect::<Vec<_>>(),
            "output_ids": outputs, "bindings": {}, "suppressed": false, "dropped": []
        }))
    }

    /// What `step` had used up is part of its kept shapes now; left alone it would come back.
    fn retire_used_up(
        &mut self,
        step: &Value,
        written: &[(String, String)],
        retired: &mut BTreeSet<String>,
        changed: &mut BTreeSet<String>,
    ) {
        for used in crate::rebuild::consumed_bodies(step) {
            if !written.iter().any(|(part, _)| *part == used) {
                self.retire_body(&used, retired, changed);
            }
        }
    }

    /// Lists the ids of steps that are gone, as SimpleCAD does, so none is given out again.
    fn note_retired(&mut self, retired: &BTreeSet<String>) {
        let mut listed: BTreeSet<String> = self.payload["retired_ids"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|id| id.as_str().map(String::from))
            .collect();
        listed.extend(retired.iter().cloned());
        // Sorted, as reading a project and Redo leave it.
        self.payload["retired_ids"] = json!(listed);
    }

    /// `keep_last_good` for a step that does not make exactly one part: all its parts are kept as they are shown.
    pub(super) fn keep_several(
        &mut self,
        step_id: &str,
        original: &[u8],
        shown: &HashMap<String, Shape>,
    ) -> Result<Report, String> {
        let (position, step) = self.recipe(step_id)?;
        let written = self.parts_written(step_id);
        if written.is_empty() {
            return Err("This step makes no part to keep. Delete the step instead.".into());
        }
        let mut shapes = BTreeMap::new();
        for (part, object) in &written {
            let shape = shown
                .get(object)
                .ok_or_else(|| format!("\"{part}\" has no shape to keep."))?;
            shapes.insert(part.clone(), shape.clone());
        }
        let mut model = self.clone();
        let label = kept_label(step["name"].as_str().unwrap_or("Step"));
        let kept = model.kept_step(step_id, &label, &written, &shapes)?;
        model.payload["features"][position] = kept;
        model.forget_notes([&step_id.to_string()]);
        let (mut retired, mut changed) = (BTreeSet::new(), BTreeSet::from([step_id.to_string()]));
        model.retire_used_up(&step, &written, &mut retired, &mut changed);
        model.note_retired(&retired);
        let stale = super::dependents(&model.payload, &changed);
        let report = crate::rebuild::rebuild(&mut model, original, shown, &stale)?;
        if let Some(error) = report.failures.get(step_id) {
            return Err(error.clone());
        }
        // What the kept step leads to must be what was shown, or keeping it would move a part.
        for (part, object) in &written {
            let built = report.bodies.iter().find(|body| body.id == *object);
            if !built
                .and_then(|body| body.shape.as_ref())
                .is_some_and(|built| same_shape(&shapes[part], built))
            {
                return Err(format!(
                    "\"{part}\" could not be kept exactly as it is. Repair this step's input instead."
                ));
            }
        }
        model.prune_groups();
        model.push_undo("Keep as it is", self.document())?;
        *self = model;
        Ok(report)
    }

    /// A kept Align or Stack as a Move of its part to the same place, which still follows that part's own steps. None
    /// when the part it moved is not as it was, or the placement is more than a move.
    #[allow(clippy::too_many_arguments)]
    fn placement_kept_as_move(
        &self,
        step: &Value,
        label: &str,
        part: &str,
        object: &str,
        before: &Model,
        original: &[u8],
        built: &BTreeMap<String, Shape>,
    ) -> Option<Value> {
        let input = step["inputs"]["body"]["__body__"].as_str()?;
        let binding = &step["bindings"][input];
        let source = binding["feature_id"].as_str()?;
        let unchanged =
            signatures(&before.payload)?.get(source) == signatures(&self.payload)?.get(source);
        if !unchanged {
            return None;
        }
        let (from_name, _) = before
            .parts_written(source)
            .into_iter()
            .find(|(_, id)| Some(id.as_str()) == binding["object_id"].as_str())?;
        let from = crate::rebuild::step_outputs(before, original, source)
            .ok()?
            .remove(&from_name)?;
        placement_move(step, label, part, object, &from, built.get(part)?)
    }
}

fn kept_label(name: &str) -> String {
    if name.ends_with(" (kept)") {
        name.to_string()
    } else {
        format!("{name} (kept)")
    }
}

/// Whether `step` reads or writes one of the parts in `objects`.
fn touches(step: &Value, objects: &HashSet<String>) -> bool {
    reads(step, objects)
        || step["output_ids"]
            .as_object()
            .into_iter()
            .flatten()
            .any(|(_, object)| object.as_str().is_some_and(|id| objects.contains(id)))
}

/// Whether `step` takes one of the parts in `objects` as an input.
fn reads(step: &Value, objects: &HashSet<String>) -> bool {
    step["bindings"]
        .as_object()
        .into_iter()
        .flatten()
        .any(|(_, binding)| {
            binding["object_id"]
                .as_str()
                .is_some_and(|object| objects.contains(object))
        })
}

/// Whether `step` writes the part `name` (as `object`, when given), and has not had it deleted.
fn writes(step: &Value, name: &str, object: Option<&str>) -> bool {
    let lists = |key: &str| {
        step[key]
            .as_array()
            .is_some_and(|list| list.iter().any(|entry| entry == name))
    };
    lists("outputs") && !lists("dropped") && object.is_none_or(|id| step["output_ids"][name] == id)
}

/// Points every reference in `value` that names step `gone` at the earlier step that made the same part, found by the
/// reference's object id or body name. Returns whether anything changed.
fn reread(value: &mut Value, gone: &str, earlier: &HashMap<(&str, String), String>) -> bool {
    match value {
        Value::Array(list) => list
            .iter_mut()
            .fold(false, |any, entry| reread(entry, gone, earlier) | any),
        Value::Object(map) => {
            let mut any = false;
            if map.get("feature_id").and_then(Value::as_str) == Some(gone) {
                let writer = ["object_id", "body"].into_iter().find_map(|key| {
                    let part = map.get(key)?.as_str()?.to_string();
                    earlier.get(&(key, part))
                });
                if let Some(writer) = writer {
                    map.insert("feature_id".into(), json!(writer));
                    any = true;
                }
            }
            map.values_mut()
                .fold(any, |any, entry| reread(entry, gone, earlier) | any)
        }
        _ => false,
    }
}

/// Whether two shapes are the same, face for face: for any shape, round ones with hardly any corners included.
/// Volume, and each face's kind, area and centre, come from the exact geometry; bounds would not do, as a shape
/// the window has meshed measures them from its mesh. Faces are matched in any order: a boolean rebuilt from a
/// kept shape can list the same faces differently.
pub(super) fn same_shape(a: &Shape, b: &Shape) -> bool {
    if std::rc::Rc::ptr_eq(a, b) {
        return true;
    }
    close(occt::volume(a), occt::volume(b))
        && matches!(
            (occt::face_fingerprints(a), occt::face_fingerprints(b)),
            (Ok(x), Ok(y)) if same_faces(&x, y.iter().collect())
        )
}

fn close(x: f64, y: f64) -> bool {
    (x - y).abs() <= slack(x.abs().max(y.abs()))
}

fn slack(size: f64) -> f64 {
    1e-6 * size.max(1.0)
}

/// Whether every face of `x` has its own like face in `y`. Sorted along one axis, so only near faces are compared.
fn same_faces(x: &[occt::FaceFingerprint], mut y: Vec<&occt::FaceFingerprint>) -> bool {
    if x.len() != y.len() {
        return false;
    }
    y.sort_by(|a, b| a.center[0].total_cmp(&b.center[0]));
    let mut taken = vec![false; y.len()];
    x.iter().all(|face| {
        // A little wider than `close` allows, which then decides.
        let reach = 2.0 * slack(face.center[0].abs());
        let from = y.partition_point(|other| other.center[0] < face.center[0] - reach);
        let found = (from..y.len())
            .take_while(|&at| y[at].center[0] <= face.center[0] + reach)
            .find(|&at| {
                !taken[at]
                    && y[at].geometry == face.geometry
                    && close(y[at].measure, face.measure)
                    && face
                        .center
                        .iter()
                        .zip(&y[at].center)
                        .all(|(a, b)| close(*a, *b))
            });
        found.is_some_and(|at| {
            taken[at] = true;
            true
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::rc::Rc;

    /// A part rebuilt from a kept shape can list the same faces in another order, as a boolean does with its inputs
    /// the other way round: still the same shape. A part with a face moved is not.
    #[test]
    fn the_same_faces_in_another_order_are_the_same_shape() {
        let block = |size: [f64; 3], at: [f64; 3]| {
            let made = occt::make_box(size[0], size[1], size[2]).unwrap();
            occt::transform_shape(&made, &occt::trsf_translation(&at), true).unwrap()
        };
        let (a, b) = (
            block([10.0; 3], [0.0; 3]),
            block([10.0; 3], [5.0, 5.0, 5.0]),
        );
        let ab: Shape = Rc::new(occt::fuse(&a, &b).unwrap());
        let ba: Shape = Rc::new(occt::fuse(&b, &a).unwrap());
        let centres = |shape: &Shape| {
            occt::face_fingerprints(shape)
                .unwrap()
                .iter()
                .map(|face| face.center)
                .collect::<Vec<_>>()
        };
        assert_ne!(centres(&ab), centres(&ba), "the order should differ");
        assert!(same_shape(&ab, &ba));
        // The second block a little further along: the same volume and number of faces, but not the same shape.
        let moved = block([10.0; 3], [5.0, 5.0, -5.0]);
        let other: Shape = Rc::new(occt::fuse(&a, &moved).unwrap());
        assert!(!same_shape(&ab, &other));
    }
}
