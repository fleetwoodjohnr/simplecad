//! Copy and paste (brief §item 10), as SimpleCAD 0.4's tests/test_model_clipboard.py: a paste is an independent copy
//! with its own editable history, pasted by the same path as importing a project.

use scad::document::{ImportedPart, Model};
use scad::rebuild::{Report, Shape};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap};
use std::rc::Rc;

/// A model with the bodies as the window would show them, by body ID.
struct Doc {
    model: Model,
    shown: HashMap<String, Shape>,
    /// The file it was opened from, which saves and rebuilds read from, as in the app.
    original: Vec<u8>,
}

impl Doc {
    fn new() -> Self {
        Doc {
            model: Model::empty(),
            shown: HashMap::new(),
            original: Vec::new(),
        }
    }

    fn id(&self, name: &str) -> String {
        let bodies = self.model.payload["bodies"].as_array().unwrap();
        let body = bodies.iter().find(|body| body["name"] == name);
        body.unwrap_or_else(|| panic!("no body {name}"))["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = self.model.payload["bodies"]
            .as_array()
            .unwrap()
            .iter()
            .map(|body| body["name"].as_str().unwrap().to_owned())
            .collect();
        names.sort();
        names
    }

    fn shape(&self, name: &str) -> Shape {
        self.shown[&self.id(name)].clone()
    }

    /// Volume and bounds.
    fn state(&self, name: &str) -> (f64, [f64; 6]) {
        let shape = self.shape(name);
        let bounds = occt::bounds(&shape).unwrap();
        (occt::volume(&shape), bounds.try_into().unwrap())
    }

    fn took(&mut self, report: &Report) {
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        self.shown = report
            .bodies
            .iter()
            .filter_map(|body| Some((body.id.clone(), body.shape.clone()?)))
            .collect();
    }

    fn add(&mut self, kind: &str, inputs: Value) -> String {
        let (name, shape) = scad::rebuild::create_primitive(&mut self.model, kind, inputs).unwrap();
        self.shown.insert(self.id(&name), Rc::new(shape));
        name
    }

    fn moved(&mut self, name: &str, dx: f64) {
        let shape = self.shape(name);
        let moved = scad::rebuild::create_transform(
            &mut self.model,
            name,
            &shape,
            "Move",
            json!({ "dx": dx, "dy": 0.0, "dz": 0.0 }),
        )
        .unwrap();
        self.shown.insert(self.id(name), Rc::new(moved));
    }

    fn operation(&mut self, kind: &str, body: &str, inputs: Value) {
        let report = self
            .model
            .add_body_operation(kind, body, inputs, &self.original, &self.shown)
            .unwrap();
        self.took(&report);
    }

    /// Rounds the edge whose middle is nearest `point`.
    fn fillet(&mut self, body: &str, point: [f64; 3], radius: &str) {
        let shape = self.shape(body);
        let edges = occt::edge_fingerprints(&shape).unwrap();
        let far = |center: &[f64]| (0..3).map(|i| (center[i] - point[i]).powi(2)).sum::<f64>();
        let edge = (0..edges.len())
            .min_by(|a, b| far(&edges[*a].curve.center).total_cmp(&far(&edges[*b].curve.center)))
            .unwrap() as u32;
        let report = self
            .model
            .add_edge_finish("fillet", body, &[edge], radius, &self.original, &self.shown)
            .unwrap();
        self.took(&report);
    }

    fn copy(&self, items: &[&str]) -> Vec<u8> {
        let items: Vec<String> = items.iter().map(|item| item.to_string()).collect();
        self.model
            .copy_parts(&items, &self.original, &self.shown)
            .unwrap()
            .project
    }

    /// Pastes as importing a project does, and gives the pasted bodies' names.
    fn paste(&mut self, copied: &[u8], offset: [f64; 3]) -> Result<Vec<String>, String> {
        let source = scad::project::read(copied)?;
        let parts = scad::document::parts(&source)?;
        let (model, bodies) = self.model.import_project(&source, copied, parts, offset)?;
        self.model = model;
        let mut names = Vec::new();
        for body in bodies {
            self.shown.insert(body.id, body.shape.unwrap());
            names.push(body.name);
        }
        Ok(names)
    }

    fn step_ids(&self) -> BTreeSet<String> {
        self.model.steps().into_iter().map(|step| step.id).collect()
    }

    /// The step of `kind` that wrote the body, newest first.
    fn step(&self, kind: &str, body: &str) -> String {
        let features = self.model.payload["features"].as_array().unwrap();
        let found = features.iter().rev().find(|step| {
            step["type"] == kind
                && step["outputs"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|name| name == body)
        });
        found.unwrap_or_else(|| panic!("no {kind} step for {body}"))["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    fn edit(&mut self, step: &str, key: &str, value: &str) {
        let report = self
            .model
            .edit_step_settings(
                step,
                [(key.to_string(), value.to_string())].into(),
                &self.original,
                &self.shown,
            )
            .unwrap();
        self.took(&report);
    }

    /// Every step replayed from its recipe, none from a saved result.
    fn rebuilt_from_scratch(&self) -> Report {
        let saved = self.model.save(&self.original).unwrap();
        let mut model = self.model.clone();
        model.payload["cache"]["entries"] = json!({});
        let report =
            scad::rebuild::rebuild(&mut model, &saved, &HashMap::new(), &self.step_ids()).unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        report
    }

    fn reopened(&self) -> Doc {
        let saved = self.model.save(&self.original).unwrap();
        let project = scad::project::read(&saved).unwrap();
        let parts = scad::document::parts(&project).unwrap();
        Doc {
            model: Model::open(&project),
            shown: parts
                .into_iter()
                .map(|body| (body.id, body.shape.unwrap()))
                .collect(),
            original: saved,
        }
    }
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-3
}

#[test]
fn a_paste_is_an_independent_copy_with_its_own_history() {
    let mut doc = Doc::new();
    doc.add(
        "box",
        json!({ "width": "10 mm", "depth": "12 mm", "height": "14 mm" }),
    );
    doc.moved("Box", 5.0);
    let original = doc.state("Box");
    let before = doc.step_ids();
    let copied = doc.copy(&["Box"]);

    assert_eq!(doc.paste(&copied, [20.0, 0.0, 0.0]).unwrap(), ["Box2"]);
    let pasted = doc.state("Box2");
    assert!(
        close(pasted.1[0] - original.1[0], 20.0),
        "{pasted:?} {original:?}"
    );
    let added: BTreeSet<_> = doc.step_ids().difference(&before).cloned().collect();
    assert_eq!(added.len(), 3, "the box, its move and the paste's move");
    assert!(doc.state("Box") == original);

    let width = doc.step("box", "Box2");
    doc.edit(&width, "width", "25 mm");
    let wide = doc.state("Box2");
    assert!(close(wide.1[3] - wide.1[0], 25.0), "{wide:?}");
    assert_eq!(doc.state("Box"), original);
    assert_eq!(doc.paste(&copied, [40.0, 0.0, 0.0]).unwrap(), ["Box3"]);
    doc.rebuilt_from_scratch();
}

#[test]
fn a_paste_keeps_nested_groups() {
    let mut doc = Doc::new();
    let cube = |x: &str| json!({ "width": "5 mm", "depth": "5 mm", "height": "5 mm", "x": x });
    let pair = [doc.add("box", cube("0 mm")), doc.add("box", cube("20 mm"))];
    let inner = doc.model.group(&pair).unwrap();
    let third = doc.add("box", cube("40 mm"));
    let outer = doc.model.group(&[inner.clone(), third]).unwrap();
    let copied = doc.copy(&[&outer]);

    let pasted = doc.paste(&copied, [60.0, 0.0, 0.0]).unwrap();
    assert_eq!(pasted, ["Box4", "Box5", "Box6"]);
    let groups = doc.model.groups();
    assert_eq!(groups.len(), 4, "{groups:?}");
    let holding = |members: &[&str]| {
        let found = groups.iter().find(|(_, held)| {
            held.len() == members.len()
                && members
                    .iter()
                    .all(|member| held.iter().any(|name| name == member))
        });
        found
            .unwrap_or_else(|| panic!("no group of {members:?} in {groups:?}"))
            .0
            .clone()
    };
    let copy_of_inner = holding(&["Box4", "Box5"]);
    let copy_of_outer = holding(&[&copy_of_inner, "Box6"]);
    assert!(copy_of_inner != inner && copy_of_outer != outer);
}

#[test]
fn a_paste_keeps_later_history_and_appearance_and_undoes_as_one() {
    let mut doc = Doc::new();
    doc.add("cylinder", json!({ "radius": "6 mm", "height": "12 mm" }));
    doc.moved("Cylinder", 15.0);
    doc.add(
        "box",
        json!({ "width": "9 mm", "depth": "8 mm", "height": "7 mm" }),
    );
    doc.model.payload["bodies"][1]["color"] = json!("#dd8844");
    doc.model.payload["bodies"][0]["color"] = json!("#112233");
    let features = doc.model.payload["features"].clone();
    let copied = doc.copy(&["Cylinder"]);

    assert_eq!(doc.paste(&copied, [40.0, 0.0, 0.0]).unwrap(), ["Cylinder2"]);
    assert_eq!(
        doc.model.payload["features"].as_array().unwrap()[..3],
        features.as_array().unwrap()[..]
    );
    let color = |doc: &Doc, name: &str| {
        let id = doc.id(name);
        let bodies = doc.model.payload["bodies"].as_array().unwrap();
        bodies
            .iter()
            .find(|body| body["id"] == id.as_str())
            .unwrap()["color"]
            .clone()
    };
    assert_eq!(color(&doc, "Cylinder2"), "#112233");
    assert_eq!(color(&doc, "Box"), "#dd8844");

    doc.model.undo().unwrap();
    assert_eq!(doc.names(), ["Box", "Cylinder"]);
    doc.model.redo().unwrap();
    assert_eq!(doc.names(), ["Box", "Cylinder", "Cylinder2"]);
}

/// A 20 mm cylinder split down the middle.
fn split_cylinder() -> Doc {
    let mut doc = Doc::new();
    doc.add("cylinder", json!({ "radius": "10 mm", "height": "30 mm" }));
    doc.operation(
        "split",
        "Cylinder",
        json!({ "normal": [1.0, 0.0, 0.0], "origin": [0.0, 0.0, 0.0], "position": "0 mm" }),
    );
    doc
}

#[test]
fn pasting_one_split_half_makes_an_independent_half_without_its_twin() {
    let mut doc = split_cylinder();
    let originals = ["Cylinder A", "Cylinder B"].map(|name| doc.state(name));
    let copied = doc.copy(&["Cylinder A"]);

    assert_eq!(
        doc.paste(&copied, [40.0, 0.0, 0.0]).unwrap(),
        ["Cylinder A2"]
    );
    assert_eq!(doc.names(), ["Cylinder A", "Cylinder A2", "Cylinder B"]);
    let half = doc.state("Cylinder A2");
    assert!(
        close(half.0, originals[0].0) && close(half.1[0] - originals[0].1[0], 40.0),
        "{half:?}"
    );
    // Rebuilding the paste's last step takes the copy from what was copied: the split isn't run again.
    let split = doc.step("split", "Cylinder A2");
    let saved = doc.model.save(&doc.original).unwrap();
    let last = doc.model.steps().pop().unwrap().id;
    let mut model = doc.model.clone();
    let report = scad::rebuild::rebuild(
        &mut model,
        &saved,
        &HashMap::new(),
        &BTreeSet::from([last.clone()]),
    )
    .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    assert!(
        report.rebuilt.contains(&last) && !report.rebuilt.contains(&split),
        "{:?}",
        report.rebuilt
    );

    // Rounding and cutting the copy never moves the original halves.
    doc.fillet("Cylinder A2", [40.0, 10.0, 15.0], "1 mm");
    let tool = doc.add("box", json!({ "width": "4 mm", "depth": "4 mm", "height": "40 mm", "x": "33 mm", "y": "-2 mm", "z": "-5 mm" }));
    doc.operation(
        "boolean",
        "Cylinder A2",
        json!({ "operation": "cut", "tools": [tool], "keep_tool": false }),
    );
    assert!(doc.state("Cylinder A2").0 < half.0);
    assert_eq!(
        ["Cylinder A", "Cylinder B"].map(|name| doc.state(name)),
        originals
    );
    doc.rebuilt_from_scratch();
}

#[test]
fn one_bin_of_an_organizer_pastes_as_an_organizer_of_its_own() {
    let mut doc = Doc::new();
    let bin = |id: &str, x: f64| {
        json!({ "id": id, "label": "Bin", "kind": "bin", "x": x, "y": 0.0, "width": 60.0, "depth": 40.0, "height": 30.0,
            "columns": 1, "rows": 1 })
    };
    let layout = json!({ "system": "exact", "width": 200.0, "depth": 100.0, "height": 40.0, "clearance": 1.0, "gap": 0.5,
        "wall": 1.2, "floor": 1.6, "corner": 4.0, "items": [bin("a", 0.0), bin("b", 60.5)] });
    let report = doc
        .model
        .add_organizer(layout, &doc.original, &doc.shown)
        .unwrap();
    doc.took(&report);
    let original = doc.state("Bin2");
    let copied = doc.copy(&["Bin2"]);
    assert_eq!(doc.paste(&copied, [0.0, 90.0, 0.0]).unwrap(), ["Bin3"]);
    assert_eq!(doc.names(), ["Bin", "Bin2", "Bin3"]);
    let pasted = doc.state("Bin3");
    assert!(
        close(pasted.0, original.0) && close(pasted.1[1] - original.1[1], 90.0),
        "{pasted:?}"
    );

    // Opened in the plan, the copy's organizer has that one bin, and making it wider leaves the others alone.
    let step = doc.step("drawer_organizer", "Bin3");
    let steps = doc.model.steps();
    let settings = steps.iter().find(|each| each.id == step).unwrap();
    let mut layout: Value =
        serde_json::from_str(&settings.face_settings.as_ref().unwrap()["layout"]).unwrap();
    assert_eq!(layout["items"].as_array().unwrap().len(), 1);
    assert_eq!(layout["items"][0]["name"], "Bin3");
    layout["items"][0]["width"] = json!(80.0);
    let report = doc
        .model
        .edit_organizer(&step, layout, &doc.original, &doc.shown)
        .unwrap();
    doc.took(&report);
    assert_eq!(doc.names(), ["Bin", "Bin2", "Bin3"]);
    assert_eq!(doc.state("Bin2"), original);
    let wider = doc.state("Bin3").1;
    assert!(close(wider[3] - wider[0], 80.0) && close(wider[1], pasted.1[1]));
    doc.rebuilt_from_scratch();
}

#[test]
fn a_copy_of_a_cut_and_rounded_part_stays_itself_after_saving_and_without_its_source() {
    let mut doc = Doc::new();
    doc.add(
        "box",
        json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
    );
    doc.add(
        "cylinder",
        json!({ "radius": "5 mm", "height": "40 mm", "x": "20 mm", "y": "15 mm", "z": "-10 mm" }),
    );
    doc.operation(
        "boolean",
        "Box",
        json!({ "operation": "cut", "tools": ["Cylinder"], "keep_tool": false }),
    );
    doc.fillet("Box", [40.0, 0.0, 10.0], "2 mm");
    let original = doc.state("Box");
    let copied = doc.copy(&["Box"]);
    let copy = doc.paste(&copied, [60.0, 0.0, 0.0]).unwrap().remove(0);
    assert!(close(doc.state(&copy).0, original.0));

    let mut reopened = doc.reopened();
    assert!(close(reopened.state(&copy).0, original.0));
    let fillet = reopened.step("fillet", &copy);
    reopened.edit(&fillet, "radius", "4 mm");
    assert!(reopened.state(&copy).0 < original.0);
    assert!(close(reopened.state("Box").0, original.0));

    // The source and all its history gone, the copy doesn't notice.
    let kept = doc.state(&copy);
    let report = doc
        .model
        .delete_bodies(&["Box".into()], None, &doc.original, &doc.shown)
        .unwrap();
    doc.took(&report);
    assert!(!doc.names().contains(&"Box".into()));
    assert!(close(doc.state(&copy).0, kept.0));
}

#[test]
fn a_pasted_joint_part_names_its_own_connectors() {
    let mut doc = Doc::new();
    doc.add(
        "box",
        json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
    );
    doc.add(
        "box",
        json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
    );
    let pair = scad::connect::contact_faces(&doc.shape("Box"), &doc.shape("Box2")).unwrap()[0];
    let inputs = json!({ "style": "connector", "male": "a", "size": "medium", "retention": "standard", "material": "petg",
        "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3", "min_wall": "0.8", "lead_in": "0.4",
        "count": 2, "spacing": "80", "edge_offset": "1", "seat": false });
    let report = doc
        .model
        .add_clip_joint(
            ("Box", pair.a),
            ("Box2", pair.b),
            inputs,
            &doc.original,
            &doc.shown,
        )
        .unwrap();
    doc.took(&report);
    let joint = doc.step("clip_joint", "Clip");
    let copied = doc.copy(&["Clip"]);

    assert_eq!(doc.paste(&copied, [80.0, 0.0, 0.0]).unwrap(), ["Clip3"]);
    let pasted = doc.step("clip_joint", "Clip3");
    let features = doc.model.payload["features"].as_array().unwrap();
    let step = features
        .iter()
        .find(|step| step["id"] == pasted.as_str())
        .unwrap();
    let listed = step["inputs"]["connector_names"].as_array().unwrap();
    assert!(
        !listed.iter().any(|name| name == "Clip" || name == "Clip2"),
        "{listed:?}"
    );
    assert_eq!(doc.step("clip_joint", "Clip"), joint);
    assert_eq!(doc.names(), ["Box", "Box2", "Clip", "Clip2", "Clip3"]);
    doc.rebuilt_from_scratch();
}

#[test]
fn copies_of_copies_count_on() {
    let mut doc = split_cylinder();
    let mut source = "Cylinder A".to_string();
    let mut names = Vec::new();
    for _ in 0..3 {
        let copied = doc.copy(&[&source]);
        source = doc.paste(&copied, [40.0, 0.0, 0.0]).unwrap().remove(0);
        names.push(source.clone());
    }
    assert_eq!(names, ["Cylinder A2", "Cylinder A3", "Cylinder A4"]);
}

#[test]
fn a_copy_pastes_into_another_project_with_its_imports_and_values() {
    let mut source = Doc::new();
    let solid = occt::make_box(8.0, 6.0, 4.0).unwrap();
    let blob = occt::write_brep(&solid).unwrap();
    let imported = source
        .model
        .add_imports(
            vec![ImportedPart {
                name: "Bracket".into(),
                asset: blob.clone(),
                placed: blob,
                note: String::new(),
            }],
            [0.0; 3],
        )
        .unwrap()
        .remove(0);
    source.shown.insert(source.id(&imported), Rc::new(solid));
    source.model.payload["parameters"] =
        json!([{ "name": "side", "expression": "12 mm", "dimension": "length", "comment": "" }]);
    let cube = source.add(
        "box",
        json!({ "width": "side", "depth": "side", "height": "side", "x": "20 mm" }),
    );
    let copied = source.copy(&[&imported, &cube]);

    // Into a new project: the value keeps its name, and the import's file comes along into the saved project.
    let mut other = Doc::new();
    let names = other.paste(&copied, [0.0; 3]).unwrap();
    assert_eq!(names, [imported.as_str(), cube.as_str()]);
    assert_eq!(other.model.payload["parameters"][0]["name"], "side");
    let reopened = other.reopened();
    assert!(close(reopened.state(&imported).0, 192.0) && close(reopened.state(&cube).0, 1728.0));
    reopened.rebuilt_from_scratch();

    // Into one that has the value already, the copy's gets its own.
    let mut taken = Doc::new();
    taken.model.payload["parameters"] =
        json!([{ "name": "side", "expression": "3 mm", "dimension": "length", "comment": "" }]);
    let names = taken.paste(&copied, [0.0; 3]).unwrap();
    assert!(close(taken.state(&names[1]).0, 1728.0));
    assert_eq!(taken.model.payload["parameters"][1]["name"], "side_copy");
    taken.rebuilt_from_scratch();
}

#[test]
fn something_else_on_the_clipboard_changes_nothing() {
    let mut doc = Doc::new();
    doc.add(
        "box",
        json!({ "width": "10 mm", "depth": "10 mm", "height": "10 mm" }),
    );
    let before = doc.model.payload.clone();
    assert!(doc.paste(b"not a project", [0.0; 3]).is_err());
    let mut damaged = doc.copy(&["Box"]);
    let half = damaged.len() / 2;
    damaged.truncate(half);
    assert!(doc.paste(&damaged, [0.0; 3]).is_err());
    assert_eq!(doc.model.payload, before);
    assert!(
        doc.model
            .copy_parts(&["Nothing".into()], &[], &doc.shown)
            .is_err()
    );
    assert!(doc.model.copy_parts(&[], &[], &doc.shown).is_err());
}

/// A part with a step waiting to be repaired can't be moved, so it's copied as the solid it shows, and the copy says
/// so; the others keep their history.
#[test]
fn a_part_with_a_step_to_repair_is_copied_as_a_solid() {
    let mut doc = Doc::new();
    doc.add(
        "box",
        json!({ "width": "20 mm", "depth": "20 mm", "height": "20 mm" }),
    );
    doc.add(
        "cylinder",
        json!({ "radius": "4 mm", "height": "40 mm", "x": "10 mm", "y": "10 mm", "z": "-10 mm" }),
    );
    doc.operation(
        "boolean",
        "Box",
        json!({ "operation": "cut", "tools": ["Cylinder"], "keep_tool": true }),
    );
    doc.add(
        "box",
        json!({ "width": "5 mm", "depth": "5 mm", "height": "5 mm", "x": "40 mm" }),
    );
    let report = doc
        .model
        .delete_bodies(&["Cylinder".into()], None, &doc.original, &doc.shown)
        .unwrap();
    assert!(
        !report.failures.is_empty(),
        "the cut should be waiting for its tool"
    );
    doc.shown = report
        .bodies
        .iter()
        .filter_map(|b| Some((b.id.clone(), b.shape.clone()?)))
        .collect();
    assert!(doc.model.editable("Box").is_err());
    let shown = doc.state("Box").0;

    let copied = doc
        .model
        .copy_parts(&["Box".into(), "Box2".into()], &doc.original, &doc.shown)
        .unwrap();
    assert_eq!(copied.solid, ["Box"]);
    // Pasted in the project's order: the rebuild listed the part waiting for repair last.
    let mut other = Doc::new();
    assert_eq!(
        other.paste(&copied.project, [30.0, 0.0, 0.0]).unwrap(),
        ["Box2", "Box"]
    );
    assert!(close(other.state("Box").0, shown));
    let kinds: Vec<String> = other.model.payload["features"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step["type"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(
        kinds,
        ["embedded_import", "box", "move", "move"],
        "{kinds:?}"
    );
    other.reopened().rebuilt_from_scratch();
}

/// Choosing every part of a group copies the group with them; choosing some of them doesn't.
#[test]
fn copying_all_of_a_group_brings_the_group() {
    let mut doc = Doc::new();
    let cube = |x: &str| json!({ "width": "5 mm", "depth": "5 mm", "height": "5 mm", "x": x });
    let pair = [doc.add("box", cube("0 mm")), doc.add("box", cube("20 mm"))];
    doc.model.group(&pair).unwrap();
    let whole = doc.copy(&["Box", "Box2"]);
    assert_eq!(
        scad::project::read(&whole).unwrap().model["groups"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let one = doc.copy(&["Box"]);
    assert_eq!(
        scad::project::read(&one).unwrap().model["groups"]
            .as_array()
            .unwrap()
            .len(),
        0
    );
}

/// A part whose history holds a kept shape (a delete that kept what it built) pastes with the shape's file, under its
/// new name: it rebuilds from scratch, and copies again.
#[test]
fn a_kept_shape_pastes_with_its_file_under_the_new_name() {
    let mut doc = Doc::new();
    doc.add(
        "box",
        json!({ "width": "20 mm", "depth": "20 mm", "height": "20 mm" }),
    );
    doc.add(
        "cylinder",
        json!({ "radius": "4 mm", "height": "40 mm", "x": "10 mm", "y": "10 mm", "z": "-10 mm" }),
    );
    doc.operation(
        "boolean",
        "Box",
        json!({ "operation": "cut", "tools": ["Cylinder"], "keep_tool": true }),
    );
    let report = doc
        .model
        .delete(
            scad::document::Removal::Bodies(&["Cylinder".into()], None),
            scad::document::Dependents::Keep,
            &doc.original,
            &doc.shown,
        )
        .unwrap();
    doc.took(&report);
    assert!(doc.model.steps().iter().any(|step| step.kind == "kept"));
    let cut = doc.state("Box").0;
    let copied = doc.copy(&["Box"]);

    // Into a project that has a Box already, so the copy needs a new name.
    let mut other = Doc::new();
    other.add(
        "box",
        json!({ "width": "5 mm", "depth": "5 mm", "height": "5 mm", "x": "-30 mm" }),
    );
    assert_eq!(other.paste(&copied, [40.0, 0.0, 0.0]).unwrap(), ["Box2"]);
    assert!(close(other.state("Box2").0, cut));
    let reopened = other.reopened();
    let rebuilt = reopened.rebuilt_from_scratch();
    let mut found: Vec<(&str, i64)> = rebuilt
        .bodies
        .iter()
        .map(|body| {
            (
                body.name.as_str(),
                occt::volume(body.shape.as_ref().unwrap()).round() as i64,
            )
        })
        .collect();
    found.sort();
    assert_eq!(found, [("Box", 125), ("Box2", cut.round() as i64)]);

    // And it copies again from where it was pasted.
    let again = reopened.copy(&["Box2"]);
    let mut third = Doc::new();
    assert_eq!(third.paste(&again, [0.0; 3]).unwrap(), ["Box2"]);
    third.reopened().rebuilt_from_scratch();
    assert!(close(third.state("Box2").0, cut));
}

/// Brief §16: a part's appearance goes with it. The paste is a project import, which renames the part and keeps what
/// the copy said of its look.
#[test]
fn a_pasted_part_keeps_the_colour_and_opacity_it_was_copied_with() {
    let mut doc = Doc::new();
    let part = doc.add(
        "box",
        json!({ "width": "20 mm", "depth": "20 mm", "height": "10 mm" }),
    );
    doc.model
        .set_appearance(
            std::slice::from_ref(&part),
            Some(Some("#aa3311".into())),
            Some(Some(0.6)),
        )
        .unwrap();
    let copied = doc.copy(&[&part]);
    let pasted = doc.paste(&copied, [50.0, 0.0, 0.0]).unwrap();
    assert_eq!(pasted.len(), 1);
    assert_ne!(pasted[0], part);
    let look = |name: &str| {
        let each = doc
            .model
            .appearances()
            .into_iter()
            .find(|each| each.name == name)
            .unwrap();
        (each.color, each.opacity)
    };
    assert_eq!(look(&pasted[0]), (Some("#aa3311".into()), Some(0.6)));
    assert_eq!(look(&part), (Some("#aa3311".into()), Some(0.6)));
}

/// A split's halves are new parts, and start with the look of the part they came from; one coloured afterwards is its own.
#[test]
fn a_split_gives_its_halves_the_look_of_the_part_it_split() {
    let mut doc = Doc::new();
    let part = doc.add("cylinder", json!({ "radius": "10 mm", "height": "30 mm" }));
    doc.model
        .set_appearance(
            std::slice::from_ref(&part),
            Some(Some("#336699".into())),
            Some(Some(0.5)),
        )
        .unwrap();
    doc.operation(
        "split",
        &part,
        json!({ "normal": [1.0, 0.0, 0.0], "origin": [0.0, 0.0, 0.0], "position": "0 mm" }),
    );
    let looks = |doc: &Doc| -> Vec<(String, Option<String>, Option<f64>)> {
        doc.model
            .appearances()
            .into_iter()
            .map(|each| (each.name, each.color, each.opacity))
            .collect()
    };
    let both = [
        (
            "Cylinder A".to_string(),
            Some("#336699".to_string()),
            Some(0.5),
        ),
        (
            "Cylinder B".to_string(),
            Some("#336699".to_string()),
            Some(0.5),
        ),
    ];
    assert_eq!(looks(&doc), both);
    // One half coloured again is its own; and a rebuild keeps what each has.
    doc.model
        .set_appearance(&["Cylinder B".into()], Some(Some("#112233".into())), None)
        .unwrap();
    let step = doc.step("split", "Cylinder A");
    let report = doc
        .model
        .edit_step_settings(
            &step,
            [("position".to_string(), "2 mm".to_string())].into(),
            &doc.original,
            &doc.shown,
        )
        .unwrap();
    doc.took(&report);
    assert_eq!(looks(&doc)[0].1.as_deref(), Some("#336699"));
    assert_eq!(looks(&doc)[1].1.as_deref(), Some("#112233"));
}
