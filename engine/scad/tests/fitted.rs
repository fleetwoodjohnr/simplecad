//! Fitted parts: a lid, cap, base or plug drawn from the face clicked, with its clearance, and following that face.

use scad::document::Model;
use scad::fitted::kinds;
use scad::rebuild::Report;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::rc::Rc;

type Shown = HashMap<String, scad::rebuild::Shape>;

/// The flat face of `shape` whose normal is `normal`, the highest or lowest along it.
fn facing(shape: &occt::Shape, normal: [f64; 3], outermost: bool) -> u32 {
    let along = |v: [f64; 3]| (0..3).map(|i| v[i] * normal[i]).sum::<f64>();
    let faces = occt::faces(shape).unwrap();
    let mut found: Vec<(f64, u32)> = (0..)
        .zip(faces)
        .filter(|(_, face)| face.planar && along(face.normal) > 0.999)
        .map(|(index, face)| (along(face.center), index))
        .collect();
    found.sort_by(|a, b| a.0.total_cmp(&b.0));
    if outermost {
        found.last().unwrap().1
    } else {
        found[0].1
    }
}

fn shown_of(report: &Report) -> Shown {
    report
        .bodies
        .iter()
        .filter_map(|body| Some((body.id.clone(), body.shape.clone()?)))
        .collect()
}

/// A 40 × 30 × 20 box, hollowed from its top with 2 mm walls when `open`.
fn case(open: bool) -> (Model, Shown, scad::rebuild::Shape) {
    let mut model = Model::empty();
    let size = json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" });
    let (_, shape) = scad::rebuild::create_primitive(&mut model, "box", size).unwrap();
    let id = model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    if !open {
        let shape = Rc::new(shape);
        return (model, HashMap::from([(id, shape.clone())]), shape);
    }
    let top = facing(&shape, [0.0, 0.0, 1.0], true);
    let picked = scad::align::PickedFace {
        shape: &shape,
        name: "Box",
        index: top,
    };
    let hollow = scad::rebuild::create_face_feature(
        &mut model,
        picked,
        "shell",
        json!({ "thickness": "2 mm" }),
        None,
    )
    .unwrap();
    let hollow = Rc::new(hollow);
    (model, HashMap::from([(id, hollow.clone())]), hollow)
}

fn settings(style: &str) -> Value {
    json!({ "style": style, "thickness": "2 mm", "depth": "5 mm", "wall": "2 mm", "clearance": "0.3" })
}

fn fit(model: &mut Model, shown: &Shown, face: u32, inputs: Value) -> Result<Report, String> {
    let report = model.add_fitted_part(("Box", face), inputs, &[], shown)?;
    match report.failures.values().next() {
        Some(error) => Err(error.clone()),
        None => Ok(report),
    }
}

fn made(report: &Report) -> scad::rebuild::Shape {
    report.bodies.last().unwrap().shape.clone().unwrap()
}

fn close(value: f64, expected: f64, what: &str) {
    assert!(
        (value - expected).abs() < 1e-3 * expected.abs().max(1.0),
        "{what}: {value} is not {expected}"
    );
}

const UP: [f64; 3] = [0.0, 0.0, 1.0];
const DOWN: [f64; 3] = [0.0, 0.0, -1.0];

#[test]
fn the_face_clicked_says_what_fits_it() {
    let (_, _, solid) = case(false);
    let (_, _, open) = case(true);
    let first = |shape: &occt::Shape, face| kinds(shape, face).unwrap()[0];
    assert_eq!(first(&open, facing(&open, UP, true)), "lid", "a rim");
    assert_eq!(
        first(&open, facing(&open, UP, false)),
        "plug",
        "a pocket's floor"
    );
    assert_eq!(
        first(&open, facing(&open, DOWN, true)),
        "base",
        "the underside"
    );
    assert_eq!(first(&solid, facing(&solid, UP, true)), "cap", "a flat top");
}

#[test]
fn a_lid_sits_on_the_rim_with_its_lip_clear_of_the_walls() {
    let (mut model, shown, body) = case(true);
    let rim = facing(&body, UP, true);
    let report = fit(&mut model, &shown, rim, settings("lid")).unwrap();
    let lid = made(&report);
    assert!(occt::common_volume(&lid, &body).unwrap() < 1e-6);
    // The cover, and a 2 mm wall 5 mm deep, 0.15 mm clear of a 36 × 26 opening on every side.
    let (w, d) = (36.0 - 0.3, 26.0 - 0.3);
    let lip = (w * d - (w - 4.0) * (d - 4.0)) * 5.0;
    close(occt::volume(&lid), 40.0 * 30.0 * 2.0 + lip, "the lid");
    let bounds = occt::bounds(&lid).unwrap();
    close(bounds[5] - bounds[2], 7.0, "its height");
    assert_eq!(report.bodies.last().unwrap().name, "Lid");
}

#[test]
fn a_cap_and_a_base_go_round_the_outside() {
    let (model, shown, body) = case(false);
    for (style, normal) in [("cap", UP), ("base", DOWN)] {
        let face = facing(&body, normal, true);
        let part = made(&fit(&mut model.clone(), &shown, face, settings(style)).unwrap());
        assert!(occt::common_volume(&part, &body).unwrap() < 1e-6);
        let (w, d) = (40.3, 30.3);
        let volume = (w + 4.0) * (d + 4.0) * 7.0 - w * d * 5.0;
        close(occt::volume(&part), volume, style);
    }
}

#[test]
fn a_plug_fills_a_pocket_or_a_round_hole() {
    let (mut model, shown, body) = case(true);
    let floor = facing(&body, UP, false);
    let plug = made(&fit(&mut model, &shown, floor, settings("plug")).unwrap());
    // From the pocket's floor to its rim, 18 mm, under a flange 2 mm wider than the pocket.
    let volume = (36.0 - 0.3) * (26.0 - 0.3) * 18.0 + 40.0 * 30.0 * 2.0;
    close(occt::volume(&plug), volume, "a pocket's plug");

    let (mut model, shown, body) = case(false);
    let (id, _) = shown.iter().next().unwrap();
    let picked = scad::align::PickedFace {
        shape: &body,
        name: "Box",
        index: facing(&body, UP, true),
    };
    let drill = json!({ "style": "simple", "depth_mode": "through", "diameter": "10 mm" });
    let drilled = Rc::new(
        scad::rebuild::create_face_feature(&mut model, picked, "hole", drill, None).unwrap(),
    );
    let wall = (0..)
        .zip(occt::cylinders(&drilled).unwrap())
        .find(|(_, data)| data.internal)
        .unwrap()
        .0;
    assert_eq!(kinds(&drilled, wall).unwrap(), ["plug"]);
    let shown = HashMap::from([(id.clone(), drilled.clone())]);
    let plug = made(&fit(&mut model, &shown, wall, settings("plug")).unwrap());
    let area = |radius: f64| std::f64::consts::PI * radius * radius;
    close(
        occt::volume(&plug),
        area(4.85) * 5.0 + area(7.0) * 2.0,
        "a hole's plug",
    );
    assert!(occt::common_volume(&plug, &drilled).unwrap() < 1e-6);
}

#[test]
fn a_lid_follows_its_part_and_can_be_edited() {
    let (mut model, shown, body) = case(true);
    let rim = facing(&body, UP, true);
    let report = fit(&mut model, &shown, rim, settings("lid")).unwrap();
    let steps = model.steps();
    let step = |name: &str| {
        let found = steps.iter().find(|step| step.name == name);
        found.unwrap().id.clone()
    };
    let shown = shown_of(&report);
    let wider = [("width".to_string(), "60 mm".to_string())].into();
    let report = model
        .edit_step_settings(&step("Box"), wider, &[], &shown)
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let bounds = occt::bounds(&made(&report)).unwrap();
    close(bounds[3] - bounds[0], 60.0, "the wider lid");
    let shown = shown_of(&report);
    let thicker = [("thickness".to_string(), "4 mm".to_string())].into();
    let report = model
        .edit_step_settings(&step("Lid"), thicker, &[], &shown)
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let bounds = occt::bounds(&made(&report)).unwrap();
    close(bounds[5] - bounds[2], 9.0, "the thicker lid");
}

#[test]
fn what_cannot_fit_says_why() {
    let (model, shown, body) = case(true);
    let rim = facing(&body, UP, true);
    let with = |changes: Value| {
        let mut inputs = settings("lid");
        for (key, value) in changes.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        fit(&mut model.clone(), &shown, rim, inputs).err().unwrap()
    };
    // The floor is 18 mm down.
    assert!(with(json!({ "depth": "25 mm" })).contains("smaller depth"));
    assert!(with(json!({ "thickness": "0" })).contains("thickness must be more than zero"));
    assert!(with(json!({ "style": "hat" })).contains("Choose a lid"));
}
