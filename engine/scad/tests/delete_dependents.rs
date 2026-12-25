//! Deleting something other steps use (`Model::delete`): the deleted part stays gone, no step is left needing
//! repair, and each choice does exactly what its plan said. `delete.rs` covers `delete_bodies` itself.

use scad::align::PickedFace;
use scad::document::{Consequences, Dependents, ImportedPart, Model, Removal};
use scad::rebuild::{Report, Shape};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::rc::Rc;

fn data(name: &str) -> (Vec<u8>, Model) {
    let original = std::fs::read(format!(
        "{}/tests/data/{name}.scad3",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap();
    let model = Model::open(&scad::project::read(&original).unwrap());
    (original, model)
}

/// A model made in the test, with the bodies as the window would show them.
struct Project {
    model: Model,
    shown: HashMap<String, Shape>,
}

impl Project {
    /// A 40 × 30 × 20 box called Box.
    fn new() -> Self {
        let solid = occt::make_box(40.0, 30.0, 20.0).unwrap();
        let model = Model::new_box(occt::write_brep(&solid).unwrap()).unwrap();
        let mut project = Project {
            model,
            shown: HashMap::new(),
        };
        project.show("Box", Rc::new(solid));
        project
    }

    fn id(&self, name: &str) -> String {
        self.model.payload["bodies"]
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["name"] == name)
            .unwrap_or_else(|| panic!("no body {name}"))["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    fn show(&mut self, name: &str, shape: Shape) {
        self.shown.insert(self.id(name), shape);
    }

    fn shape(&self, name: &str) -> Shape {
        self.shown[&self.id(name)].clone()
    }

    fn took(&mut self, report: &Report) {
        self.shown = shapes(report);
    }

    fn add(&mut self, kind: &str, inputs: Value) -> String {
        let (name, shape) = scad::rebuild::create_primitive(&mut self.model, kind, inputs).unwrap();
        self.show(&name, Rc::new(shape));
        name
    }

    fn moved(&mut self, name: &str, dx: &str) {
        let shape = self.shape(name);
        let moved = scad::rebuild::create_transform(
            &mut self.model,
            name,
            &shape,
            "Move",
            json!({ "dx": dx, "dy": "0", "dz": "0" }),
        )
        .unwrap();
        self.show(name, Rc::new(moved));
    }

    /// Sets `moving` down on top of `target`.
    fn stack(&mut self, moving: &str, target: &str) {
        let (a, b) = (self.shape(moving), self.shape(target));
        let (placed, _) = scad::align::place(
            &mut self.model,
            PickedFace {
                name: moving,
                shape: &a,
                index: face(&a, 2, false),
            },
            PickedFace {
                name: target,
                shape: &b,
                index: face(&b, 2, true),
            },
            json!({ "operation": "stack", "offset": "0 mm", "rotation": "0 deg", "flip": false }),
        )
        .unwrap();
        self.show(moving, Rc::new(placed));
    }

    fn face_feature(&mut self, name: &str, axis: usize, kind: &str, inputs: Value) {
        let shape = self.shape(name);
        let made = scad::rebuild::create_face_feature(
            &mut self.model,
            PickedFace {
                name,
                shape: &shape,
                index: face(&shape, axis, true),
            },
            kind,
            inputs,
            None,
        )
        .unwrap();
        self.show(name, Rc::new(made));
    }

    fn operation(&mut self, kind: &str, body: &str, inputs: Value) {
        let report = self
            .model
            .add_body_operation(kind, body, inputs, &[], &self.shown)
            .unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        self.took(&report);
    }

    fn plan(&self, removal: Removal<'_>) -> Option<scad::document::DeletePlan> {
        let before = (self.model.document(), self.model.history_len("undo"));
        let plan = self.model.delete_plan(removal, &[], &self.shown).unwrap();
        assert_eq!(
            before,
            (self.model.document(), self.model.history_len("undo")),
            "asking changes nothing"
        );
        // Asked without a rebuild: the same steps, or that only a rebuild tells.
        let quick = self.model.delete_users(removal).unwrap();
        assert_eq!(quick.is_some(), plan.is_some());
        if let (Some(quick), Some(plan)) = (quick, &plan)
            && !quick.is_empty()
        {
            assert_eq!(quick, plan.users);
        }
        plan
    }
}

/// Whether the window would ask before deleting.
fn asks(plan: Option<scad::document::DeletePlan>) -> bool {
    plan.is_some_and(|plan| !plan.users.is_empty())
}

/// The face furthest along `axis` (or back along it).
fn face(shape: &occt::Shape, axis: usize, furthest: bool) -> u32 {
    let sign = if furthest { 1.0 } else { -1.0 };
    (0..occt::faces(shape).unwrap().len() as u32)
        .max_by(|a, b| {
            let at = |i: &u32| sign * occt::face_fingerprint(shape, *i).unwrap().center[axis];
            at(a).total_cmp(&at(b))
        })
        .unwrap()
}

fn shapes(report: &Report) -> HashMap<String, Shape> {
    report
        .bodies
        .iter()
        .filter_map(|body| Some((body.id.clone(), body.shape.clone()?)))
        .collect()
}

/// Each part's name with its volume and bounds, rounded: what "stays as it is" compares.
fn parts(report: &Report) -> BTreeMap<String, Vec<i64>> {
    report
        .bodies
        .iter()
        .map(|body| {
            (
                body.name.clone(),
                measure(body.shape.as_ref().expect("a shape")),
            )
        })
        .collect()
}

fn measure(shape: &occt::Shape) -> Vec<i64> {
    let mut values = occt::bounds(shape).unwrap();
    values.push(occt::volume(shape));
    values.push(occt::faces(shape).unwrap().len() as f64);
    values.iter().map(|v| (v * 1e4).round() as i64).collect()
}

fn names(report: &Report) -> BTreeSet<String> {
    report.bodies.iter().map(|b| b.name.clone()).collect()
}

fn set(names: &[&str]) -> BTreeSet<String> {
    names.iter().map(|n| n.to_string()).collect()
}

fn kinds(model: &Model) -> Vec<(String, String)> {
    model
        .steps()
        .into_iter()
        .map(|step| (step.name, step.kind))
        .collect()
}

/// After any delete: every step builds as saved, and saved and reopened the project rebuilds to the same parts.
fn sound(model: &Model, original: &[u8], report: &Report) {
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    for step in model.steps() {
        assert!(
            !matches!(step.state.as_str(), "failed" | "needs_attention"),
            "{} is {}: {:?}",
            step.name,
            step.state,
            step.message
        );
    }
    assert!(
        model
            .body_steps()
            .iter()
            .all(|(_, _, blocked)| blocked.is_none())
    );
    let saved = model.save(original).unwrap();
    let mut reopened = Model::open(&scad::project::read(&saved).unwrap());
    let stale: BTreeSet<String> = reopened.steps().into_iter().map(|step| step.id).collect();
    let rebuilt = scad::rebuild::rebuild(&mut reopened, &saved, &HashMap::new(), &stale).unwrap();
    assert!(
        rebuilt.failures.is_empty(),
        "reopened: {:?}",
        rebuilt.failures
    );
    assert_eq!(parts(&rebuilt), parts(report), "reopened");
}

/// The document without what the engine works out again: the ids it notes for each group's members, and listed
/// assets no step uses. Every asset a step does use must stay listed.
fn written(mut document: Value) -> Value {
    for group in document["groups"].as_array_mut().into_iter().flatten() {
        group.as_object_mut().unwrap().remove("member_ids");
    }
    let used: BTreeSet<String> = document["features"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|step| {
            let one = step["inputs"]["asset"].as_str();
            let each = step["inputs"]["assets"].as_object().into_iter().flatten();
            one.into_iter()
                .chain(each.filter_map(|(_, asset)| asset.as_str()))
                .map(String::from)
        })
        .collect();
    let listed: BTreeSet<String> = document["assets"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|asset| asset.as_str().map(String::from))
        .collect();
    assert!(
        used.is_subset(&listed),
        "assets in use but not listed: {used:?} / {listed:?}"
    );
    document["assets"] = json!(used);
    document
}

/// Undo gives back exactly what was there, and Redo what the delete made.
fn undo_and_redo(model: &mut Model, before: &Value) {
    let after = written(model.document());
    let deleted = model.clone();
    model.move_history(false).unwrap();
    // Steps that lost an input, and got it back: debug builds compare these with lists made from scratch.
    model.steps_after(&deleted);
    deleted.steps_after(model);
    same_document(written(model.document()), written(before.clone()), "Undo");
    model.move_history(true).unwrap();
    same_document(written(model.document()), after, "Redo");
}

fn same_document(got: Value, expected: Value, at: &str) {
    for (key, value) in expected.as_object().unwrap() {
        assert_eq!(&got[key], value, "{at}: {key}");
    }
}

/// The reported bug: A is deleted, but the Arrange step that reads it used to show A again and ask for repair.
#[test]
fn an_arranged_part_stays_gone_whichever_is_chosen() {
    let (original, model) = data("arrange/grid");
    let none = HashMap::new();
    let a = ["A".to_string()];
    let removal = Removal::Bodies(&a, None);
    let plan = model
        .delete_plan(removal, &original, &none)
        .unwrap()
        .expect("Arrange uses A");
    assert_eq!(plan.users, ["Arrange"]);
    assert_eq!(plan.delete.does.steps, ["Arrange"]);
    assert!(
        plan.delete.does.deleted.is_empty(),
        "{:?}",
        plan.delete.does
    );
    // Without the Arrange step the other boxes it moved go back.
    assert_eq!(plan.delete.does.changed, ["B", "C", "D"]);
    let kept = plan.keep.unwrap().expect("their shapes can be kept");
    let (keep, planned) = (kept.does, [plan.delete.model, kept.model]);
    assert_eq!(
        keep,
        Consequences {
            kept: vec!["B".into(), "C".into(), "D".into()],
            ..Default::default()
        }
    );

    for choice in [Dependents::Delete, Dependents::Keep] {
        let mut candidate = model.clone();
        let report = candidate.delete(removal, choice, &original, &none).unwrap();
        // What the plan carried out is what the delete does, so the window can take it as it is.
        let carried = &planned[usize::from(choice == Dependents::Keep)];
        assert_eq!(carried.document(), candidate.document(), "{choice:?}");
        assert_eq!(names(&report), set(&["B", "Base", "C", "D"]), "{choice:?}");
        sound(&candidate, &original, &report);
        let arrange = candidate
            .steps()
            .into_iter()
            .find(|s| s.name.starts_with("Arrange"));
        assert_eq!(
            arrange.map(|s| (s.name, s.kind)),
            (choice == Dependents::Keep).then(|| ("Arrange (kept)".into(), "kept".into()))
        );
        assert_eq!(candidate.history_len("undo"), model.history_len("undo") + 1);
        assert_eq!(
            candidate.history()["undo"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()["label"],
            "Delete"
        );
        undo_and_redo(&mut candidate, &model.document());
    }
}

#[test]
fn a_part_nothing_else_uses_deletes_without_asking() {
    let mut project = Project::new();
    let other = project.add(
        "box",
        json!({ "width": "5 mm", "depth": "5 mm", "height": "5 mm", "x": "60 mm" }),
    );
    project.moved(&other, "5");
    let names_ = [other];
    let removal = Removal::Bodies(&names_, None);
    assert!(!asks(project.plan(removal)));
    let before = project.model.document();
    let report = project
        .model
        .delete(removal, Dependents::Delete, &[], &project.shown)
        .unwrap();
    assert_eq!(names(&report), set(&["Box"]));
    assert_eq!(kinds(&project.model).len(), 1);
    sound(&project.model, &[], &report);
    undo_and_redo(&mut project.model, &before);
}

#[test]
fn deleting_a_combine_result_does_not_bring_its_tool_back() {
    let mut project = Project::new();
    let tool = project.add(
        "box",
        json!({ "width": "4 mm", "depth": "4 mm", "height": "40 mm", "x": "3 mm", "y": "3 mm", "z": "-5 mm" }),
    );
    project.operation(
        "boolean",
        "Box",
        json!({ "tools": [tool], "operation": "cut", "keep_tool": false }),
    );
    let box_ = ["Box".to_string()];
    let removal = Removal::Bodies(&box_, None);
    assert!(!asks(project.plan(removal)));
    let report = project
        .model
        .delete(removal, Dependents::Delete, &[], &project.shown)
        .unwrap();
    assert!(report.bodies.is_empty(), "{:?}", names(&report));
    assert!(
        kinds(&project.model).is_empty(),
        "{:?}",
        kinds(&project.model)
    );
}

#[test]
fn a_cut_whose_kept_tool_is_deleted_goes_or_stays_cut() {
    let mut project = Project::new();
    let tool = project.add(
        "box",
        json!({ "width": "4 mm", "depth": "4 mm", "height": "40 mm", "x": "3 mm", "y": "3 mm", "z": "-5 mm" }),
    );
    project.operation(
        "boolean",
        "Box",
        json!({ "tools": [tool], "operation": "cut", "keep_tool": true }),
    );
    let cut = measure(&project.shape("Box"));
    let tools = [tool];
    let removal = Removal::Bodies(&tools, None);
    let plan = project.plan(removal).expect("Combine uses the tool");
    assert_eq!(plan.users, ["Combine"]);
    assert_eq!(plan.delete.does.changed, ["Box"]);
    assert_eq!(plan.keep.unwrap().unwrap().does.kept, ["Box"]);

    let mut keep = project.model.clone();
    let report = keep
        .delete(removal, Dependents::Keep, &[], &project.shown)
        .unwrap();
    assert_eq!(parts(&report), BTreeMap::from([("Box".to_string(), cut)]));
    sound(&keep, &[], &report);
    undo_and_redo(&mut keep, &project.model.document());

    let report = project
        .model
        .delete(removal, Dependents::Delete, &[], &project.shown)
        .unwrap();
    assert!((occt::volume(report.bodies[0].shape.as_ref().unwrap()) - 24000.0).abs() < 1e-6);
    sound(&project.model, &[], &report);
}

/// A part stacked on the deleted one and then moved: the stack alone is kept (as a Move), so the later Move is not
/// applied twice.
#[test]
fn keeping_a_step_in_the_middle_leaves_the_later_steps_to_apply_once() {
    let mut project = Project::new();
    let top = project.add(
        "box",
        json!({ "width": "10 mm", "depth": "10 mm", "height": "5 mm", "x": "80 mm" }),
    );
    project.stack(&top, "Box");
    project.moved(&top, "7");
    let placed = measure(&project.shape(&top));
    let base = ["Box".to_string()];
    let removal = Removal::Bodies(&base, None);
    assert_eq!(
        project.plan(removal).expect("the stack uses Box").users,
        ["Stack"]
    );

    let mut keep = project.model.clone();
    let report = keep
        .delete(removal, Dependents::Keep, &[], &project.shown)
        .unwrap();
    assert_eq!(parts(&report), BTreeMap::from([(top.clone(), placed)]));
    assert_eq!(
        kinds(&keep),
        [("Box2", "box"), ("Stack (kept)", "move"), ("Move", "move")]
            .map(|(a, b)| (a.to_string(), b.to_string()))
    );
    sound(&keep, &[], &report);
    undo_and_redo(&mut keep, &project.model.document());

    // Deleted instead, the stack goes and the Move applies to the part where it was made.
    let report = project
        .model
        .delete(removal, Dependents::Delete, &[], &project.shown)
        .unwrap();
    let bounds = occt::bounds(report.bodies[0].shape.as_ref().unwrap()).unwrap();
    assert!(
        (bounds[0] - 87.0).abs() < 1e-6 && bounds[2].abs() < 1e-6,
        "{bounds:?}"
    );
    sound(&project.model, &[], &report);
}

#[test]
fn a_round_part_stacked_on_a_deleted_one_keeps_its_place() {
    let mut project = Project::new();
    let cylinder = project.add(
        "cylinder",
        json!({ "radius": "5 mm", "height": "8 mm", "x": "80 mm" }),
    );
    project.stack(&cylinder, "Box");
    // Measured from an unmeshed copy, before and after: a meshed shape's bounds come from its mesh.
    let fresh =
        |shape: &occt::Shape| measure(&occt::read_brep(&occt::write_brep(shape).unwrap()).unwrap());
    let placed = fresh(&project.shape(&cylinder));
    // As the window shows them: meshed.
    for shape in project.shown.values() {
        occt::mesh(shape, 0.5, 0.5).unwrap();
    }
    let base = ["Box".to_string()];
    let report = project
        .model
        .delete(
            Removal::Bodies(&base, None),
            Dependents::Keep,
            &[],
            &project.shown,
        )
        .unwrap();
    assert_eq!(report.bodies.len(), 1);
    assert_eq!(report.bodies[0].name, cylinder);
    assert_eq!(fresh(report.bodies[0].shape.as_ref().unwrap()), placed);
}

/// "Keep as it is" on a round part, which could not confirm it had kept a shape with fewer than three corners.
#[test]
fn a_cylinder_that_lost_its_target_can_be_kept_as_it_is() {
    let mut project = Project::new();
    let cylinder = project.add(
        "cylinder",
        json!({ "radius": "5 mm", "height": "8 mm", "x": "80 mm" }),
    );
    project.stack(&cylinder, "Box");
    let broken = project
        .model
        .delete_bodies(&["Box".into()], None, &[], &project.shown)
        .unwrap();
    let align = broken
        .failures
        .keys()
        .next()
        .expect("the stack lost its target")
        .clone();
    let report = project
        .model
        .keep_last_good(&align, &[], &shapes(&broken))
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
}

/// A part with a texture, a shell, a hole, a mirror and a thread: all of it goes together, and none of those steps
/// counts as using it.
#[test]
fn a_textured_shelled_holed_and_threaded_part_deletes_whole() {
    let mut project = Project::new();
    project.face_feature("Box", 2, "shell", json!({ "thickness": "2 mm" }));
    project.face_feature(
        "Box",
        0,
        "hole",
        json!({ "diameter": "6 mm", "depth": "10 mm" }),
    );
    project.face_feature("Box", 1, "face_texture", json!({ "depth": "0.4 mm" }));
    project.operation("mirror", "Box", json!({ "plane": "yz" }));
    let rod = project.add(
        "cylinder",
        json!({ "radius": "5 mm", "height": "20 mm", "x": "60 mm" }),
    );
    let shape = project.shape(&rod);
    let side = (0..occt::faces(&shape).unwrap().len() as u32)
        .find(|i| occt::face_fingerprint(&shape, *i).unwrap().geometry == "cylinder")
        .unwrap();
    let threaded = scad::rebuild::create_face_feature(
        &mut project.model,
        PickedFace {
            name: &rod,
            shape: &shape,
            index: side,
        },
        "thread",
        json!({ "length": "10 mm", "resize": true }),
        None,
    )
    .unwrap();
    project.show(&rod, Rc::new(threaded));
    assert_eq!(
        kinds(&project.model).len(),
        7,
        "{:?}",
        kinds(&project.model)
    );
    let both = ["Box".to_string(), rod];
    assert!(!asks(project.plan(Removal::Bodies(&both, None))));
    let before = project.model.document();
    let report = project
        .model
        .delete(
            Removal::Bodies(&both, None),
            Dependents::Delete,
            &[],
            &project.shown,
        )
        .unwrap();
    assert!(
        report.bodies.is_empty() && kinds(&project.model).is_empty(),
        "{:?}",
        kinds(&project.model)
    );
    sound(&project.model, &[], &report);
    undo_and_redo(&mut project.model, &before);
}

#[test]
fn a_plane_on_a_deleted_part_goes_with_it() {
    let mut project = Project::new();
    let top = face(&project.shape("Box"), 2, true);
    let report = project
        .model
        .add_offset_plane("Box", top, "5", &[], &project.shown)
        .unwrap();
    project.took(&report);
    let base = ["Box".to_string()];
    let removal = Removal::Bodies(&base, None);
    let plan = project
        .plan(removal)
        .expect("the plane reads a face of Box");
    assert_eq!(plan.users.len(), 1, "{:?}", plan.users);
    // There is no part to keep: either way the plane goes.
    assert_eq!(plan.delete.does.steps, plan.users);
    assert_eq!(plan.keep.unwrap().unwrap().does.steps, plan.users);
    for choice in [Dependents::Delete, Dependents::Keep] {
        let mut candidate = project.model.clone();
        let report = candidate
            .delete(removal, choice, &[], &project.shown)
            .unwrap();
        assert!(report.bodies.is_empty() && kinds(&candidate).is_empty());
        sound(&candidate, &[], &report);
    }
}

/// Parts joined by a clip, a rail or a hinge: either part can go, and the other loses the joint or keeps it.
#[test]
fn a_joined_part_can_be_deleted_leaving_the_other_with_or_without_the_joint() {
    for fixture in [
        "clip/snap_tab",
        "clip/dovetail",
        "clip/tab_slot",
        "hinge/knuckle",
        "hinge/pin",
    ] {
        let (original, mut model) = data(fixture);
        let stale: BTreeSet<String> = model.steps().into_iter().map(|s| s.id).collect();
        let built = scad::rebuild::rebuild(&mut model, &original, &HashMap::new(), &stale).unwrap();
        assert!(built.failures.is_empty(), "{fixture}: {:?}", built.failures);
        let shown = shapes(&built);
        let whole = parts(&built);
        for gone in whole.keys() {
            let list = [gone.clone()];
            let removal = Removal::Bodies(&list, None);
            for choice in [Dependents::Delete, Dependents::Keep] {
                let mut candidate = model.clone();
                let report = candidate
                    .delete(removal, choice, &original, &shown)
                    .unwrap_or_else(|e| panic!("{fixture}, {gone}, {choice:?}: {e}"));
                assert!(
                    !names(&report).contains(gone),
                    "{fixture}, {gone}, {choice:?}"
                );
                sound(&candidate, &original, &report);
                if choice == Dependents::Keep {
                    for (name, shape) in parts(&report) {
                        assert_eq!(whole.get(&name), Some(&shape), "{fixture}, {gone}: {name}");
                    }
                }
                undo_and_redo(&mut candidate, &model.document());
            }
        }
    }
}

#[test]
fn imported_parts_and_whole_groups_delete_cleanly() {
    let mut project = Project::new();
    let solid = occt::make_box(8.0, 8.0, 8.0).unwrap();
    let brep = occt::write_brep(&solid).unwrap();
    let imported = project
        .model
        .add_imports(
            vec![ImportedPart {
                name: "Bracket".into(),
                asset: brep.clone(),
                placed: brep,
                note: String::new(),
            }],
            [0.0; 3],
        )
        .unwrap()
        .remove(0);
    project.show(&imported, Rc::new(solid));
    project.moved(&imported, "60");
    let third = project.add("sphere", json!({ "radius": "4 mm", "x": "-40 mm" }));
    let group = project
        .model
        .group(&[imported.clone(), third.clone()])
        .unwrap();
    // A part left outside the group is stacked on a part inside it.
    project.stack("Box", &imported);
    let stacked = measure(&project.shape("Box"));
    let members = [imported, third];
    let removal = Removal::Bodies(&members, Some(&group));
    assert_eq!(
        project.plan(removal).expect("the stack uses Bracket").users,
        ["Stack"]
    );
    let before = project.model.document();
    let report = project
        .model
        .delete(removal, Dependents::Keep, &[], &project.shown)
        .unwrap();
    assert_eq!(
        parts(&report),
        BTreeMap::from([("Box".to_string(), stacked)])
    );
    assert!(
        project.model.groups().is_empty(),
        "{:?}",
        project.model.groups()
    );
    sound(&project.model, &[], &report);
    undo_and_redo(&mut project.model, &before);
}

#[test]
fn deleting_every_part_a_step_uses_asks_nothing() {
    let mut project = Project::new();
    let top = project.add(
        "box",
        json!({ "width": "10 mm", "depth": "10 mm", "height": "5 mm", "x": "80 mm" }),
    );
    project.stack(&top, "Box");
    let both = ["Box".to_string(), top];
    assert!(!asks(project.plan(Removal::Bodies(&both, None))));
    let report = project
        .model
        .delete(
            Removal::Bodies(&both, None),
            Dependents::Delete,
            &[],
            &project.shown,
        )
        .unwrap();
    assert!(report.bodies.is_empty() && kinds(&project.model).is_empty());
}

#[test]
fn one_history_step_can_be_deleted_and_later_steps_build_on_the_one_before() {
    let mut project = Project::new();
    project.moved("Box", "10");
    project.moved("Box", "100");
    let first = project.model.steps()[1].id.clone();
    let removal = Removal::Step(&first);
    assert!(
        !asks(project.plan(removal)),
        "the second Move still works without the first"
    );
    let before = project.model.document();
    let report = project
        .model
        .delete(removal, Dependents::Delete, &[], &project.shown)
        .unwrap();
    assert!(
        (occt::bounds(report.bodies[0].shape.as_ref().unwrap()).unwrap()[0] - 100.0).abs() < 1e-6
    );
    assert_eq!(kinds(&project.model).len(), 2);
    sound(&project.model, &[], &report);
    undo_and_redo(&mut project.model, &before);
}

#[test]
fn deleting_the_step_that_made_a_part_asks_what_to_do_with_the_steps_after_it() {
    let mut project = Project::new();
    project.moved("Box", "10");
    let moved = measure(&project.shape("Box"));
    let made = project.model.steps()[0].id.clone();
    let removal = Removal::Step(&made);
    let plan = project.plan(removal).expect("the Move needs the box");
    assert_eq!(plan.users, ["Move"]);
    assert_eq!(
        (plan.delete.does.steps, plan.delete.does.deleted),
        (vec!["Move".to_string()], vec!["Box".to_string()])
    );
    assert_eq!(plan.keep.unwrap().unwrap().does.kept, ["Box"]);

    let mut keep = project.model.clone();
    let report = keep
        .delete(removal, Dependents::Keep, &[], &project.shown)
        .unwrap();
    assert_eq!(parts(&report), BTreeMap::from([("Box".to_string(), moved)]));
    assert_eq!(
        kinds(&keep),
        [("Move (kept)".to_string(), "kept".to_string())]
    );
    sound(&keep, &[], &report);
    undo_and_redo(&mut keep, &project.model.document());

    let report = project
        .model
        .delete(removal, Dependents::Delete, &[], &project.shown)
        .unwrap();
    assert!(report.bodies.is_empty() && kinds(&project.model).is_empty());
}

/// A kept part is an ordinary part afterwards: it moves, and can be deleted.
#[test]
fn a_kept_part_can_be_changed_and_deleted() {
    let (original, mut model) = data("arrange/grid");
    let a = ["A".to_string()];
    let report = model
        .delete(
            Removal::Bodies(&a, None),
            Dependents::Keep,
            &original,
            &HashMap::new(),
        )
        .unwrap();
    let mut shown = shapes(&report);
    let id = report
        .bodies
        .iter()
        .find(|b| b.name == "B")
        .unwrap()
        .id
        .clone();
    let moved = scad::rebuild::create_transform(
        &mut model,
        "B",
        &shown[&id],
        "Move",
        json!({ "dx": "3", "dy": "0", "dz": "0" }),
    )
    .unwrap();
    shown.insert(id, Rc::new(moved));
    let b = ["B".to_string()];
    let report = model
        .delete(
            Removal::Bodies(&b, None),
            Dependents::Delete,
            &original,
            &shown,
        )
        .unwrap();
    assert_eq!(names(&report), set(&["Base", "C", "D"]));
    sound(&model, &original, &report);
}

/// A step that was broken already has no result of its own: keeping shapes keeps what is on screen for it.
#[test]
fn keeping_shapes_keeps_what_an_already_broken_step_shows() {
    let (original, mut model) = data("arrange/grid");
    let broken = model
        .delete_bodies(&["A".into()], None, &original, &HashMap::new())
        .unwrap();
    assert!(!broken.failures.is_empty());
    // A is on screen only through the broken Arrange's fallback, and goes with it.
    let mut expected = parts(&broken);
    expected.remove("A");
    expected.remove("Base");
    let base = ["Base".to_string()];
    let before = model.document();
    let report = model
        .delete(
            Removal::Bodies(&base, None),
            Dependents::Keep,
            &original,
            &shapes(&broken),
        )
        .unwrap();
    assert_eq!(parts(&report), expected);
    sound(&model, &original, &report);
    undo_and_redo(&mut model, &before);
}

/// As some saved files have it: a step marked fine that follows a broken one, so it has no result of its own either.
#[test]
fn keeping_shapes_works_for_a_step_marked_fine_that_follows_a_broken_one() {
    let mut project = Project::new();
    let cylinder = project.add(
        "cylinder",
        json!({ "radius": "5 mm", "height": "8 mm", "x": "80 mm" }),
    );
    project.stack(&cylinder, "Box");
    let cap = project.add(
        "box",
        json!({ "width": "4 mm", "depth": "4 mm", "height": "2 mm", "x": "-40 mm" }),
    );
    project.stack(&cap, &cylinder);
    let broken = project
        .model
        .delete_bodies(&["Box".into()], None, &[], &project.shown)
        .unwrap();
    project.took(&broken);
    let last = project.model.steps().pop().unwrap().id;
    project.model.payload["diagnostics"][&last] = json!({ "state": "ok", "message": "" });
    let expected = measure(&project.shape(&cap));
    let round = [cylinder];
    let report = project
        .model
        .delete(
            Removal::Bodies(&round, None),
            Dependents::Keep,
            &[],
            &project.shown,
        )
        .unwrap();
    assert_eq!(parts(&report), BTreeMap::from([(cap, expected)]));
    sound(&project.model, &[], &report);
}

/// Some saved files hold a step that shows its old result but fails when rebuilt. Deleting half of a split rebuilds
/// the steps after the split: such a step turns up then, and must be asked about, not removed without a word.
#[test]
fn a_step_that_only_fails_when_rebuilt_is_asked_about_not_removed_silently() {
    let mut project = Project::new();
    project.operation(
        "split",
        "Box",
        json!({"normal": [1.0, 0.0, 0.0], "origin": [20.0, 0.0, 0.0], "position": "0 mm"}),
    );
    project.moved("Box B", "30");
    // As such a file has it: the Move's input names a part the split does not write, and the Move is marked fine.
    let last = project.model.payload["features"].as_array().unwrap().len() - 1;
    let step = &mut project.model.payload["features"][last];
    let bound = step["bindings"]
        .as_object_mut()
        .unwrap()
        .values_mut()
        .next()
        .unwrap();
    bound["object_id"] = json!("0000000000000000000000000000beef");
    let first = ["Box A".to_string()];
    let removal = Removal::Bodies(&first, None);
    let plan = project.plan(removal).expect("the delete rebuilds the Move");
    assert_eq!(plan.users, ["Move"]);
    assert_eq!(plan.delete.does.steps, ["Move"]);
}

/// A delete that cannot be completed changes nothing: here a part to be kept has no shape to keep.
#[test]
fn a_delete_that_fails_changes_nothing() {
    let (original, mut model) = data("arrange/grid");
    let broken = model
        .delete_bodies(&["A".into()], None, &original, &HashMap::new())
        .unwrap();
    let before = (model.document(), model.history());
    let base = ["Base".to_string()];
    let mut shown = shapes(&broken);
    shown.remove(&broken.bodies.iter().find(|b| b.name == "B").unwrap().id);
    let error = model
        .delete(
            Removal::Bodies(&base, None),
            Dependents::Keep,
            &original,
            &shown,
        )
        .err()
        .expect("B of the broken Arrange has no shape to keep");
    assert!(error.contains("\"B\""), "{error}");
    assert_eq!(before, (model.document(), model.history()));
    assert!(
        model
            .delete(
                Removal::Step("fmissing"),
                Dependents::Delete,
                &original,
                &HashMap::new()
            )
            .is_err()
    );
    assert_eq!(before, (model.document(), model.history()));
    // Deleting them too still works, and clears the old broken step with them.
    let report = model
        .delete(
            Removal::Bodies(&base, None),
            Dependents::Delete,
            &original,
            &shapes(&broken),
        )
        .unwrap();
    assert!(!names(&report).contains("Base"));
    sound(&model, &original, &report);
}

/// A project the old delete broke: Arrange still shows the deleted A and asks for repair. "Keep this shape" on it,
/// which refused any step making several parts, keeps the other boxes where they are, and A goes.
#[test]
fn a_broken_step_that_makes_several_parts_can_be_kept() {
    let (original, mut model) = data("arrange/grid");
    let broken = model
        .delete_bodies(&["A".into()], None, &original, &HashMap::new())
        .unwrap();
    let arrange = broken
        .failures
        .keys()
        .next()
        .expect("Arrange lost A")
        .clone();
    let mut expected = parts(&broken);
    expected.remove("A");
    let before = model.document();
    let report = model
        .keep_last_good(&arrange, &original, &shapes(&broken))
        .unwrap();
    assert_eq!(parts(&report), expected);
    sound(&model, &original, &report);
    undo_and_redo(&mut model, &before);
}
