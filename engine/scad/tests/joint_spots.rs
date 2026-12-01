//! Placing joints yourself: a preview rates every spot without failing, Apply refuses what it always refused, the
//! automatic layout read back as hand-placed spots gives the same joint, and History moves them.

use scad::connect::contact_faces;
use scad::document::Model;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::rc::Rc;

type Shown = HashMap<String, scad::rebuild::Shape>;

/// Two blocks touching on the 60 × 30 mm face x = 40: A (20 thick) in front of B (40 thick).
struct Pair {
    model: Model,
    shown: Shown,
    names: [String; 2],
    faces: [u32; 2],
}

impl Pair {
    fn new() -> Self {
        let mut model = Model::empty();
        let mut shown = HashMap::new();
        let mut names = Vec::new();
        for inputs in [
            json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        ] {
            let (name, shape) = scad::rebuild::create_primitive(&mut model, "box", inputs).unwrap();
            let id = model.payload["bodies"].as_array().unwrap().last().unwrap()["id"]
                .as_str()
                .unwrap()
                .to_owned();
            shown.insert(id, Rc::new(shape));
            names.push(name);
        }
        let names: [String; 2] = names.try_into().unwrap();
        let [a, b] = [0, 1].map(|i| shape(&model, &shown, &names[i]));
        let pair = contact_faces(&a, &b).unwrap()[0];
        Pair {
            model,
            shown,
            names,
            faces: [pair.a, pair.b],
        }
    }

    /// Joins them on a copy of the model: the report and the model it left.
    fn join(&self, extra: Value) -> Result<(scad::rebuild::Report, Model), String> {
        let mut inputs = json!({ "style": "peg", "male": "a", "size": "medium", "retention": "standard",
            "material": "petg", "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3",
            "min_wall": "0.8", "lead_in": "0.4", "count": 2, "spacing": "80", "edge_offset": "1", "seat": false });
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let mut model = self.model.clone();
        let report = model.add_clip_joint(
            (&self.names[0], self.faces[0]),
            (&self.names[1], self.faces[1]),
            inputs,
            &[],
            &self.shown,
        )?;
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        Ok((report, model))
    }

    /// Both parts' volumes after `report`.
    fn volumes(&self, report: &scad::rebuild::Report) -> [f64; 2] {
        [0, 1].map(|i| occt::volume(&of(report, &self.names[i])))
    }
}

fn shape(model: &Model, shown: &Shown, name: &str) -> scad::rebuild::Shape {
    let id = model.payload["bodies"]
        .as_array()
        .unwrap()
        .iter()
        .find(|body| body["name"] == name)
        .unwrap()["id"]
        .as_str()
        .unwrap();
    shown[id].clone()
}

fn of(report: &scad::rebuild::Report, name: &str) -> scad::rebuild::Shape {
    let body = report.bodies.iter().find(|body| body.name == name).unwrap();
    body.shape.clone().unwrap()
}

fn joints(report: &scad::rebuild::Report) -> Value {
    report
        .notes
        .values()
        .find_map(|note| note.get("joints"))
        .expect("the joints' note")
        .clone()
}

fn statuses(report: &scad::rebuild::Report) -> Vec<String> {
    joints(report)["spots"]
        .as_array()
        .unwrap()
        .iter()
        .map(|spot| spot["status"].as_str().unwrap().to_owned())
        .collect()
}

fn anchors(report: &scad::rebuild::Report) -> Value {
    let spots = joints(report)["spots"].as_array().unwrap().clone();
    Value::Array(spots.iter().map(|spot| spot["uv"].clone()).collect())
}

#[test]
fn a_preview_rates_each_spot_and_apply_still_refuses_a_bad_one() {
    let pair = Pair::new();
    // Spots written as world (Y, Z) from the 60 × 30 face's centre, turned into the face's own two numbers.
    let (first, _) = pair
        .join(json!({ "anchors": [[0.0, 0.0]], "spots": true }))
        .unwrap();
    let frame = joints(&first);
    let at = |y: f64, z: f64| {
        let along =
            |key: &str| y * frame[key][1].as_f64().unwrap() + z * frame[key][2].as_f64().unwrap();
        json!([along("u"), along("v")])
    };
    // A medium snug peg takes about 6.75 mm square around a 5.15 mm hole. With no edge offset: fine in the middle;
    // 11.5 up leaves 0.9 mm of wall at the top, under 1.5 times the 0.8 mm least; off the face; and on the first.
    let spots = json!([at(0.0, 0.0), at(20.0, 11.5), at(40.0, 0.0), at(2.0, 0.0)]);
    let (report, _) = pair
        .join(json!({ "anchors": spots, "spots": true, "edge_offset": "0" }))
        .unwrap();
    assert_eq!(statuses(&report), ["ok", "thin", "invalid", "invalid"]);
    let note = joints(&report);
    assert!(
        note["spots"][2]["why"]
            .as_str()
            .unwrap()
            .contains("does not fit"),
        "{note}"
    );
    assert!(note["footprint"][0].as_f64().unwrap() > 5.0, "{note}");
    assert_eq!(note["byHand"], true);
    // The shared 60 × 30 face, from its centre along its two directions.
    let number = |i: usize| note["extent"][i].as_f64().unwrap();
    let mut sides = [number(2) - number(0), number(3) - number(1)];
    sides.sort_by(f64::total_cmp);
    assert!(
        (sides[0] - 30.0).abs() < 1e-6 && (sides[1] - 60.0).abs() < 1e-6,
        "{note}"
    );
    for key in ["origin", "u", "v", "normal"] {
        assert_eq!(note[key].as_array().unwrap().len(), 3, "{key}");
    }
    // Each spot's place in the model is the face's centre moved along its two directions.
    for spot in note["spots"].as_array().unwrap() {
        for axis in 0..3 {
            let number = |value: &Value| value.as_f64().unwrap();
            let there = number(&note["origin"][axis])
                + number(&spot["uv"][0]) * number(&note["u"][axis])
                + number(&spot["uv"][1]) * number(&note["v"][axis]);
            assert!((there - number(&spot["at"][axis])).abs() < 1e-6, "{spot}");
        }
    }
    // The preview cut only the two that fit.
    let (two, _) = pair
        .join(json!({ "anchors": [at(0.0, 0.0), at(20.0, 11.5)], "edge_offset": "0" }))
        .unwrap();
    let previewed = pair.volumes(&report);
    assert!(
        pair.volumes(&two)
            .iter()
            .zip(previewed)
            .all(|(a, b)| (a - b).abs() < 1e-3)
    );
    // Without the preview's rating, the same spots are refused as they always were.
    let error = pair
        .join(json!({ "anchors": spots, "edge_offset": "0" }))
        .err()
        .unwrap();
    assert!(
        error.contains("Clip 3 does not fit clear of edges, holes, and other clips."),
        "{error}"
    );
}

#[test]
fn the_automatic_layout_read_back_as_spots_builds_the_same_joint() {
    let pair = Pair::new();
    for style in [
        json!({ "style": "peg" }),
        json!({ "style": "snap_tab", "count": 4 }),
        json!({ "style": "screw",
        "screw": "M3", "screw_length": "0", "counterbore": true }),
        json!({ "style": "hook", "size": "small", "turn": "0" }),
    ] {
        let mut survey = style.clone();
        survey["spots"] = json!(true);
        let (rated, _) = pair.join(survey).unwrap();
        let found = anchors(&rated);
        assert!(found.as_array().unwrap().len() >= 2, "{style}: {found}");
        // The automatic layout keeps its joints back from the edges, with walls to spare.
        assert!(
            statuses(&rated).iter().all(|status| status == "ok"),
            "{style}: {:?}",
            statuses(&rated)
        );
        let (automatic, _) = pair.join(style.clone()).unwrap();
        let mut placed = style.clone();
        placed["anchors"] = found.clone();
        let (by_hand, model) = pair
            .join(placed)
            .unwrap_or_else(|error| panic!("{style}: {error}"));
        for (a, b) in pair.volumes(&automatic).iter().zip(pair.volumes(&by_hand)) {
            assert!((a - b).abs() < 1e-3, "{style}: {a} against {b}");
        }
        let saved = &model.payload["features"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["inputs"];
        assert_eq!(saved["placement"], "manual", "{style}");
        assert_eq!(saved["anchors"], found, "{style}");
        assert!(saved.get("spots").is_none(), "{saved}");
    }
}

#[test]
fn history_moves_the_spots_and_gives_them_back_to_the_layout() {
    let pair = Pair::new();
    let (report, mut model) = pair.join(json!({})).unwrap();
    let automatic = pair.volumes(&report);
    let step = model.steps().pop().unwrap().id;
    let mut shown = pair.shown.clone();
    for body in &report.bodies {
        shown.insert(body.id.clone(), body.shape.clone().unwrap());
    }
    let change = |model: &mut Model, anchors: &str, survey: bool| {
        let mut changes: HashMap<String, String> =
            [("anchors".to_string(), anchors.to_string())].into();
        if survey {
            changes.insert("spots".into(), "true".into());
        }
        model.edit_step_settings(&step, changes, &[], &shown)
    };
    // One peg in the middle instead of two.
    let one = change(&mut model.clone(), "[[0, 0]]", false).unwrap();
    let removed = |volumes: [f64; 2]| (40.0 * 60.0 * 30.0) - volumes[1];
    assert!((removed(pair.volumes(&one)) - removed(automatic) / 2.0).abs() < 1.0);
    // Its preview rates the new spot without saving the question.
    let rated = change(&mut model.clone(), "[[40, 0]]", true).unwrap();
    assert_eq!(statuses(&rated), ["invalid"]);
    assert!(change(&mut model.clone(), "[[40, 0]]", false).is_err());
    // An empty list goes back to the automatic layout.
    change(&mut model, "[[0, 0]]", false).unwrap();
    let back = change(&mut model, "[]", false).unwrap();
    assert!(
        pair.volumes(&back)
            .iter()
            .zip(automatic)
            .all(|(a, b)| (a - b).abs() < 1e-3)
    );
    assert!(change(&mut model, "[[0, \"x\"]]", false).is_err());
}

#[test]
fn a_preview_can_show_the_parts_apart() {
    let pair = Pair::new();
    let (together, _) = pair.join(json!({})).unwrap();
    let (apart, _) = pair.join(json!({ "apart": true })).unwrap();
    let x = |report: &scad::rebuild::Report| occt::bounds(&of(report, &pair.names[0])).unwrap()[0];
    // A moves straight off B's face (+X), past the peg's reach; B stays put, and no volume changes.
    assert!(
        x(&apart) - x(&together) > 6.0,
        "{} {}",
        x(&apart),
        x(&together)
    );
    let b = |report: &scad::rebuild::Report| occt::bounds(&of(report, &pair.names[1])).unwrap();
    assert!(
        b(&apart)
            .iter()
            .zip(b(&together))
            .all(|(a, b)| (a - b).abs() < 1e-6)
    );
    assert!(
        pair.volumes(&apart)
            .iter()
            .zip(pair.volumes(&together))
            .all(|(a, b)| (a - b).abs() < 1e-6)
    );
}

/// Each printed connector is a part of its own: an edit from History that changes how many there are keeps the parts
/// in step with what the step says it made.
#[test]
fn printed_connectors_stay_listed_when_history_changes_how_many_there_are() {
    let pair = Pair::new();
    let (report, mut model) = pair
        .join(json!({ "style": "connector", "count": 0 }))
        .unwrap();
    let connectors = |report: &scad::rebuild::Report| {
        let mut found: Vec<String> = report
            .bodies
            .iter()
            .filter(|body| !pair.names.contains(&body.name))
            .inspect(|body| assert!(body.shape.is_some(), "{} has no shape", body.name))
            .map(|body| body.name.clone())
            .collect();
        found.sort();
        found
    };
    assert_eq!(connectors(&report), ["Clip", "Clip2"]);
    let step = model.steps().pop().unwrap().id;
    let mut shown = pair.shown.clone();
    for body in &report.bodies {
        shown.insert(body.id.clone(), body.shape.clone().unwrap());
    }
    let mut change = |key: &str, value: &str| {
        let report = model
            .edit_step_settings(
                &step,
                [(key.to_string(), value.to_string())].into(),
                &[],
                &shown,
            )
            .unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        for body in &report.bodies {
            shown.insert(body.id.clone(), body.shape.clone().unwrap());
        }
        let made = model.steps().pop().unwrap().message.unwrap();
        (connectors(&report), made)
    };
    let (found, made) = change("spacing", "30");
    assert_eq!(
        found,
        ["Clip", "Clip2", "Clip3", "Clip4", "Clip5"],
        "{made}"
    );
    assert_eq!(made, "Joined with 5 printed connectors.");
    // A seam this long never gets fewer than two on its own.
    let (found, made) = change("spacing", "120");
    assert_eq!(found, ["Clip", "Clip2"], "{made}");
    let (found, _) = change("anchors", "[[0, 0]]");
    assert_eq!(found, ["Clip"]);
    // The face's second direction runs along its 60 mm side.
    let (found, _) = change("anchors", "[[0, 0], [0, 20], [0, -20]]");
    assert_eq!(found, ["Clip", "Clip2", "Clip3"]);
    let (found, made) = change("anchors", "[]");
    assert_eq!(found, ["Clip", "Clip2"], "{made}");
}

/// A peg's size can be set outright, when it's made and again from History.
#[test]
fn peg_dimensions_are_set_when_made_and_changed_from_history() {
    let pair = Pair::new();
    let holes = |volumes: [f64; 2]| 40.0 * 60.0 * 30.0 - volumes[1];
    let (medium, _) = pair.join(json!({})).unwrap();
    let (thin, mut model) = pair
        .join(json!({ "peg_diameter": "4", "peg_length": "6" }))
        .unwrap();
    assert!(holes(pair.volumes(&thin)) < holes(pair.volumes(&medium)) * 0.7);
    let step = model.steps().pop().unwrap();
    let shown_settings = step.face_settings.clone().unwrap();
    assert_eq!(
        shown_settings.get("peg_diameter").map(String::as_str),
        Some("4")
    );
    let mut shown = pair.shown.clone();
    for body in &thin.bodies {
        shown.insert(body.id.clone(), body.shape.clone().unwrap());
    }
    let thick = model
        .edit_step_settings(
            &step.id,
            [("peg_diameter".to_string(), "5".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!((holes(pair.volumes(&thick)) - holes(pair.volumes(&medium))).abs() < 1e-3);
}

/// A tab can be turned where it is, when it's made and again from History.
#[test]
fn joints_turn_when_asked_and_history_can_turn_them() {
    let pair = Pair::new();
    // How wide the tab reaching from A into B is, along Y and along Z.
    let tab = |report: &scad::rebuild::Report| {
        let mut scratch = Model::empty();
        let (_, slab) = scad::rebuild::create_primitive(
            &mut scratch,
            "box",
            json!({ "width": "9.9 mm", "depth": "60 mm", "height": "30 mm", "x": "30 mm" }),
        )
        .unwrap();
        let mut tools = occt::shapes_new();
        occt::shapes_push(tools.pin_mut(), &slab);
        let inside = occt::combine(2, &of(report, &pair.names[0]), &tools, 0.0).unwrap();
        let bounds = occt::bounds(&inside).unwrap();
        [bounds[4] - bounds[1], bounds[5] - bounds[2]]
    };
    let one = json!({ "style": "tab_slot", "anchors": [[0.0, 0.0]] });
    let (straight, _) = pair.join(one.clone()).unwrap();
    let mut asked = one;
    asked["rotation"] = json!("90");
    let (turned, mut model) = pair.join(asked).unwrap();
    let (was, now) = (tab(&straight), tab(&turned));
    assert!((was[0] - was[1]).abs() > 1.0, "{was:?}");
    assert!(
        (was[0] - now[1]).abs() < 1e-3 && (was[1] - now[0]).abs() < 1e-3,
        "{was:?} {now:?}"
    );
    let step = model.steps().pop().unwrap();
    assert_eq!(
        step.face_settings
            .unwrap()
            .get("rotation")
            .map(String::as_str),
        Some("90")
    );
    let mut shown = pair.shown.clone();
    for body in &turned.bodies {
        shown.insert(body.id.clone(), body.shape.clone().unwrap());
    }
    let back = model
        .edit_step_settings(
            &step.id,
            [("rotation".to_string(), "0".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    let again = tab(&back);
    assert!(
        (again[0] - was[0]).abs() < 1e-3 && (again[1] - was[1]).abs() < 1e-3,
        "{again:?}"
    );
    // Round pegs and screws, and hooks (which have a slide direction), have no turn of their own to offer.
    for style in ["peg", "screw", "hook"] {
        let extra = json!({ "style": style, "size": "small", "screw": "M3", "screw_length": "0", "counterbore": false });
        let (_, model) = pair.join(extra).unwrap();
        let settings = model.steps().pop().unwrap().face_settings.unwrap();
        assert!(!settings.contains_key("rotation"), "{style}: {settings:?}");
    }
}
