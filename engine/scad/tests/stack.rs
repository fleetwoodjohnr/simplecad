//! Stack (brief §5): the contact face is chosen for you, and several parts stack as one rigid group in one step that
//! follows its target when it rebuilds.

use scad::align::contact;
use scad::document::{Dependents, Model, Removal};
use scad::rebuild::{Report, Shape};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::rc::Rc;

/// A model made in the test, with the bodies as the window would show them.
struct Project {
    model: Model,
    shown: HashMap<String, Shape>,
}

impl Project {
    /// A 40 × 30 × 20 box called Box, its corner at the origin.
    fn new() -> Self {
        let mut project = Project {
            model: Model::empty(),
            shown: HashMap::new(),
        };
        project.add(
            "box",
            json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
        );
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

    fn add(&mut self, kind: &str, inputs: Value) -> String {
        let (name, shape) = scad::rebuild::create_primitive(&mut self.model, kind, inputs).unwrap();
        self.show(&name, Rc::new(shape));
        name
    }

    fn moved(&mut self, name: &str, [x, y, z]: [f64; 3]) {
        let shape = self.shape(name);
        let moved = scad::rebuild::create_transform(
            &mut self.model,
            name,
            &shape,
            "Move",
            json!({ "dx": x.to_string(), "dy": y.to_string(), "dz": z.to_string() }),
        )
        .unwrap();
        self.show(name, Rc::new(moved));
    }

    fn took(&mut self, report: &Report) {
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        self.shown = report
            .bodies
            .iter()
            .filter_map(|body| Some((body.id.clone(), body.shape.clone()?)))
            .collect();
    }

    /// The low and high corner of a part.
    fn bounds(&self, name: &str) -> [f64; 6] {
        occt::bounds(&self.shape(name)).unwrap().try_into().unwrap()
    }

    fn middle(&self, name: &str) -> [f64; 3] {
        let b = self.bounds(name);
        std::array::from_fn(|i| (b[i] + b[i + 3]) / 2.0)
    }

    /// The face of `name` furthest along `axis`, or back along it.
    fn face(&self, name: &str, axis: usize, furthest: bool) -> u32 {
        let shape = self.shape(name);
        let sign = if furthest { 1.0 } else { -1.0 };
        (0..occt::faces(&shape).unwrap().len() as u32)
            .max_by(|a, b| {
                let at = |i: &u32| sign * occt::face_fingerprint(&shape, *i).unwrap().center[axis];
                at(a).total_cmp(&at(b))
            })
            .unwrap()
    }

    /// The face a new stack of `moving` onto face `target` of Box would set down.
    fn contact(&self, moving: &[&str], target: u32) -> Result<(usize, u32), String> {
        let shapes: Vec<Shape> = moving.iter().map(|name| self.shape(name)).collect();
        let parts: Vec<&occt::Shape> = shapes.iter().map(|s| &***s).collect();
        contact(&parts, (&self.shape("Box"), target), false)
    }

    /// Stacks `moving` (its first part's `face`) and `also` onto face `target` of Box.
    fn stack(
        &mut self,
        moving: &str,
        face: u32,
        also: &[&str],
        target: u32,
        extra: Value,
    ) -> Report {
        let mut inputs = json!({ "operation": "stack", "offset": "0 mm", "rotation": "0 deg", "flip": false,
            "placement_mode": "edge_gap", "horizontal": "center", "vertical": "center",
            "horizontal_gap": "0 mm", "vertical_gap": "0 mm" });
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let also: Vec<String> = also.iter().map(|name| name.to_string()).collect();
        let report = self
            .model
            .add_stack(
                (moving, face),
                &also,
                ("Box", target),
                inputs,
                &[],
                &self.shown,
            )
            .unwrap();
        self.took(&report);
        report
    }
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-6
}

/// The face already facing the target is the one set down, so the part doesn't turn: its bottom for the top, its
/// left side for the right side, its top for the underside.
#[test]
fn the_face_already_facing_the_target_is_set_down() {
    let mut project = Project::new();
    let moving = project.add(
        "box",
        json!({ "width": "10 mm", "depth": "12 mm", "height": "4 mm" }),
    );
    project.moved(&moving, [60.0, 0.0, 0.0]);
    for (target, expected) in [
        ((2, true), (2, false)),
        ((0, true), (0, false)),
        ((2, false), (2, true)),
        ((1, false), (1, true)),
    ] {
        let face = project.face("Box", target.0, target.1);
        let (part, chosen) = project.contact(&[&moving], face).unwrap();
        assert_eq!(
            (part, chosen),
            (0, project.face(&moving, expected.0, expected.1)),
            "onto {target:?}"
        );
    }
    let cylinder = project.add("cylinder", json!({ "radius": "5 mm", "height": "8 mm" }));
    let top = project.face("Box", 2, true);
    assert_eq!(
        project.contact(&[&cylinder], top).unwrap(),
        (0, project.face(&cylinder, 2, false))
    );
}

/// Of the faces that face the target, the one nearest it counts, however small: any other would sink the part. With
/// several parts, that is the lowest face of the group.
#[test]
fn the_lowest_face_of_the_parts_is_the_contact() {
    let mut project = Project::new();
    let wide = project.add(
        "box",
        json!({ "width": "20 mm", "depth": "20 mm", "height": "4 mm" }),
    );
    project.moved(&wide, [60.0, 0.0, 6.0]);
    let peg = project.add(
        "box",
        json!({ "width": "2 mm", "depth": "2 mm", "height": "6 mm" }),
    );
    project.moved(&peg, [90.0, 0.0, 0.0]);
    let top = project.face("Box", 2, true);
    assert_eq!(
        project.contact(&[&wide, &peg], top).unwrap(),
        (1, project.face(&peg, 2, false))
    );
}

#[test]
fn a_part_with_no_flat_face_is_refused_with_what_to_do() {
    let mut project = Project::new();
    let ball = project.add("sphere", json!({ "radius": "5 mm" }));
    let top = project.face("Box", 2, true);
    let error = project.contact(&[&ball], top).unwrap_err();
    assert!(
        error.contains("no flat face") && error.contains("Concentric"),
        "{error}"
    );
}

/// Several parts keep their places relative to each other, stay above the target, and one Undo takes them all back.
#[test]
fn several_parts_stack_as_one_rigid_group_in_one_step() {
    let mut project = Project::new();
    let a = project.add(
        "box",
        json!({ "width": "20 mm", "depth": "10 mm", "height": "10 mm" }),
    );
    project.moved(&a, [60.0, 0.0, 0.0]);
    let b = project.add(
        "box",
        json!({ "width": "6 mm", "depth": "6 mm", "height": "5 mm" }),
    );
    project.moved(&b, [90.0, 4.0, 7.0]);
    let before = (project.bounds(&a), project.bounds(&b));
    let steps = project.model.steps().len();
    let undo = project.model.history_len("undo");
    let top = project.face("Box", 2, true);
    let (part, face) = project.contact(&[&a, &b], top).unwrap();
    assert_eq!(part, 0);
    let report = project.stack(&a, face, &[&b], top, json!({}));
    assert_eq!(project.model.steps().len(), steps + 1);
    assert_eq!(project.model.history_len("undo"), undo + 1);
    assert!(
        report
            .notes
            .values()
            .any(|note| note["placement"]["at"].is_array()),
        "{:?}",
        report.notes
    );

    let after = (project.bounds(&a), project.bounds(&b));
    // Set down on Box's top, at z = 20, and the higher part still 7 above it.
    assert!(
        close(after.0[2], 20.0) && close(after.1[2], 27.0),
        "{after:?}"
    );
    // One translation for both.
    for i in 0..6 {
        assert!(
            close(after.0[i] - before.0[i], after.1[i % 3] - before.1[i % 3]),
            "{before:?} {after:?}"
        );
    }
    // The two together are centred on the face: 20 and 15.
    for axis in 0..2 {
        let low = after.0[axis].min(after.1[axis]);
        let high = after.0[axis + 3].max(after.1[axis + 3]);
        assert!(
            close((low + high) / 2.0, [20.0, 15.0][axis]),
            "axis {axis}: {low} {high}"
        );
    }

    // One Undo takes the whole stack back.
    let mut undone = project.model.clone();
    undone.undo().unwrap();
    assert_eq!(undone.steps().len(), steps);

    // The target changes and both follow it.
    let target = project.model.steps()[0].id.clone();
    let shown = project.shown.clone();
    let report = project
        .model
        .edit_step_settings(
            &target,
            HashMap::from([("height".into(), "25 mm".into())]),
            &[],
            &shown,
        )
        .unwrap();
    project.took(&report);
    assert!(close(project.bounds(&a)[2], 25.0) && close(project.bounds(&b)[2], 32.0));
}

/// A group turned to sit on a chosen side stays rigid, and no part goes into the target.
#[test]
fn a_group_that_turns_stays_rigid_and_above_the_target() {
    let mut project = Project::new();
    let a = project.add(
        "box",
        json!({ "width": "20 mm", "depth": "10 mm", "height": "10 mm" }),
    );
    project.moved(&a, [60.0, 0.0, 0.0]);
    let b = project.add(
        "box",
        json!({ "width": "6 mm", "depth": "6 mm", "height": "5 mm" }),
    );
    project.moved(&b, [90.0, 4.0, 7.0]);
    let apart = |p: &Project| {
        let (m, n) = (p.middle(&a), p.middle(&b));
        (0..3).map(|i| (m[i] - n[i]).powi(2)).sum::<f64>().sqrt()
    };
    let distance = apart(&project);
    // A's right side goes down, so B, which is further right, would end up below it.
    let side = project.face(&a, 0, true);
    let top = project.face("Box", 2, true);
    project.stack(&a, side, &[&b], top, json!({ "rotation": "30 deg" }));
    assert!(close(apart(&project), distance));
    let lowest = project.bounds(&a)[2].min(project.bounds(&b)[2]);
    assert!(close(lowest, 20.0), "{lowest}");
}

/// Deleting the target with Keep leaves both parts where the stack put them.
#[test]
fn deleting_the_target_keeps_a_stacked_group_where_it_is() {
    let mut project = Project::new();
    let a = project.add(
        "box",
        json!({ "width": "20 mm", "depth": "10 mm", "height": "10 mm" }),
    );
    project.moved(&a, [60.0, 0.0, 0.0]);
    let b = project.add(
        "box",
        json!({ "width": "6 mm", "depth": "6 mm", "height": "5 mm" }),
    );
    project.moved(&b, [90.0, 4.0, 7.0]);
    let top = project.face("Box", 2, true);
    let face = project.face(&a, 2, false);
    project.stack(&a, face, &[&b], top, json!({}));
    let placed = (project.bounds(&a), project.bounds(&b));
    let names = ["Box".to_string()];
    let report = project
        .model
        .delete(
            Removal::Bodies(&names, None),
            Dependents::Keep,
            &[],
            &project.shown,
        )
        .unwrap();
    project.took(&report);
    for (was, name) in [(placed.0, &a), (placed.1, &b)] {
        let now = project.bounds(name);
        assert!(
            (0..6).all(|i| close(was[i], now[i])),
            "{name}: {was:?} {now:?}"
        );
    }
}

/// Two parts stacked as a group on Box's top: the lower one first, the higher one in `also`.
fn stacked_group() -> (Project, String, String) {
    let mut project = Project::new();
    let a = project.add(
        "box",
        json!({ "width": "20 mm", "depth": "10 mm", "height": "10 mm" }),
    );
    project.moved(&a, [60.0, 0.0, 0.0]);
    let b = project.add(
        "box",
        json!({ "width": "6 mm", "depth": "6 mm", "height": "5 mm" }),
    );
    project.moved(&b, [90.0, 4.0, 7.0]);
    let top = project.face("Box", 2, true);
    let face = project.face(&a, 2, false);
    project.stack(&a, face, &[&b], top, json!({}));
    (project, a, b)
}

/// Deleting either part of a stacked group asks first and leaves nothing broken. Keep leaves the other where the
/// stack put it. Deleting the Stack step with it puts the other back, and the plan says it moves.
#[test]
fn deleting_a_part_of_a_stacked_group_asks_and_leaves_nothing_broken() {
    for first in [true, false] {
        for dependents in [Dependents::Delete, Dependents::Keep] {
            let (mut project, a, b) = stacked_group();
            let (gone, stays) = if first {
                (a.clone(), b.clone())
            } else {
                (b.clone(), a.clone())
            };
            let placed = project.bounds(&stays);
            let names = [gone.clone()];
            let plan = project
                .model
                .delete_plan(Removal::Bodies(&names, None), &[], &project.shown)
                .unwrap()
                .expect("asks first");
            assert_eq!(plan.users, ["Stack"]);
            let only = std::slice::from_ref(&stays);
            assert_eq!(plan.delete.does.changed, only, "and says it moves");
            assert_eq!(plan.keep.unwrap().unwrap().does.kept, only);
            let report = project
                .model
                .delete(
                    Removal::Bodies(&names, None),
                    dependents,
                    &[],
                    &project.shown,
                )
                .unwrap();
            project.took(&report);
            assert!(
                project.model.steps().iter().all(|step| step.state == "ok"),
                "nothing is left broken"
            );
            assert!(!report.bodies.iter().any(|body| body.name == gone));
            let now = project.bounds(&stays);
            let moved = (0..6).any(|i| !close(now[i], placed[i]));
            assert_eq!(
                moved,
                dependents == Dependents::Delete,
                "{placed:?} {now:?}"
            );
        }
    }
}

/// A saved group stack opens, rebuilds from scratch to the same places, and its own settings move both parts.
#[test]
fn a_saved_group_stack_rebuilds_from_scratch_and_edits_both_parts() {
    let (project, a, b) = stacked_group();
    let placed = [project.bounds(&a), project.bounds(&b)];
    let saved = project.model.save(&[]).unwrap();
    let mut reopened = Project {
        model: Model::open(&scad::project::read(&saved).unwrap()),
        shown: HashMap::new(),
    };
    let every = reopened
        .model
        .steps()
        .into_iter()
        .map(|step| step.id)
        .collect();
    let report =
        scad::rebuild::rebuild(&mut reopened.model, &saved, &HashMap::new(), &every).unwrap();
    reopened.took(&report);
    assert!(report.rebuilt.len() >= every.len(), "{:?}", report.rebuilt);
    for (was, name) in placed.iter().zip([&a, &b]) {
        let now = reopened.bounds(name);
        assert!(
            (0..6).all(|i| close(was[i], now[i])),
            "{name}: {was:?} {now:?}"
        );
    }
    let step = reopened.model.steps().pop().unwrap();
    assert_eq!(step.kind, "align");
    let report = reopened
        .model
        .edit_step_settings(
            &step.id,
            HashMap::from([("offset".into(), "3 mm".into())]),
            &saved,
            &reopened.shown.clone(),
        )
        .unwrap();
    reopened.took(&report);
    for (was, name) in placed.iter().zip([&a, &b]) {
        assert!(close(reopened.bounds(name)[2], was[2] + 3.0), "{name}");
    }
}

/// With no face pointing at the target, the largest flat face turns to meet it.
#[test]
fn a_tilted_part_turns_its_largest_face_down() {
    let mut project = Project::new();
    let slab = project.add(
        "box",
        json!({ "width": "10 mm", "depth": "12 mm", "height": "4 mm" }),
    );
    project.moved(&slab, [60.0, 0.0, 0.0]);
    let shape = project.shape(&slab);
    let tilted = scad::rebuild::create_transform(
        &mut project.model,
        &slab,
        &shape,
        "Rotate",
        json!({ "rx": "30", "ry": "0", "rz": "0" }),
    )
    .unwrap();
    project.show(&slab, Rc::new(tilted));
    let top = project.face("Box", 2, true);
    let (_, face) = project.contact(&[&slab], top).unwrap();
    let area = occt::faces(&project.shape(&slab)).unwrap()[face as usize].area;
    assert!(close(area, 120.0), "{area}");
    // Placed through the single-part path, as the window does it: flat on the top, 4 high.
    let moving = project.shape(&slab);
    let onto = project.shape("Box");
    let (placed, _) = scad::align::place(
        &mut project.model,
        scad::align::PickedFace {
            name: &slab,
            shape: &moving,
            index: face,
        },
        scad::align::PickedFace {
            name: "Box",
            shape: &onto,
            index: top,
        },
        json!({ "operation": "stack", "offset": "0 mm", "rotation": "0 deg", "flip": false }),
    )
    .unwrap();
    let bounds = occt::bounds(&placed).unwrap();
    assert!(
        close(bounds[2], 20.0) && close(bounds[5], 24.0),
        "{bounds:?}"
    );
}

#[test]
fn concentric_takes_the_round_face_that_fits() {
    let mut project = Project::new();
    let tube = project.add(
        "tube",
        json!({ "outer_radius": "10 mm", "inner_radius": "5 mm", "height": "10 mm" }),
    );
    let pin = project.add("cylinder", json!({ "radius": "4.8 mm", "height": "12 mm" }));
    let round = |name: &str, internal: bool| {
        let shape = project.shape(name);
        (0..occt::faces(&shape).unwrap().len() as u32)
            .find(|&i| {
                let data = occt::cylinder_data(&occt::sub_face(&shape, i).unwrap()).unwrap();
                data.cylindrical && data.internal == internal
            })
            .unwrap()
    };
    let (shape, bore) = (project.shape(&pin), project.shape(&tube));
    assert_eq!(
        contact(&[&shape], (&bore, round(&tube, true)), true).unwrap(),
        (0, round(&pin, false))
    );
}

/// A large mesh import has no surfaces, only triangles: in a group it still counts, so nothing of it ends up in the
/// target.
#[test]
fn a_mesh_only_part_in_a_group_stays_above_the_target() {
    let mut project = Project::new();
    let a = project.add(
        "box",
        json!({ "width": "20 mm", "depth": "10 mm", "height": "10 mm" }),
    );
    project.moved(&a, [60.0, 0.0, 0.0]);
    // A tetrahedron from x = 90 that reaches 5 below the box beside it.
    let points = [
        90.0, 0.0, -5.0, 100.0, 0.0, -5.0, 90.0, 10.0, -5.0, 90.0, 0.0, 5.0,
    ];
    let triangles = [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3];
    let mesh = occt::import_mesh(&points, &triangles, &[]).unwrap().shape;
    let brep = occt::write_brep(&mesh).unwrap();
    let names = project
        .model
        .add_imports(
            vec![scad::document::ImportedPart {
                name: "Scan".into(),
                asset: brep.clone(),
                placed: brep,
                note: String::new(),
            }],
            [0.0; 3],
        )
        .unwrap();
    let scan = names[0].clone();
    project.show(&scan, Rc::new(mesh));
    let top = project.face("Box", 2, true);
    let face = project.face(&a, 2, false);
    project.stack(&a, face, &[&scan], top, json!({}));
    let lowest = scad::align::exact_bounds(&project.shape(&scan)).unwrap()[2];
    assert!(close(lowest, 20.0), "the mesh's lowest point: {lowest}");
    assert!(
        close(project.bounds(&a)[2], 25.0),
        "{:?}",
        project.bounds(&a)
    );
}
