//! Making holes (brief §11): on a flat face they're saved as places on the face, measured from its middle, so they
//! follow it; a new hole goes in the middle unless the middle is off the face; a preview rates each place; and holes
//! saved by earlier versions rebuild as they were.

use scad::align::PickedFace;
use scad::document::Model;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::f64::consts::PI;
use std::rc::Rc;

struct Part {
    model: Model,
    name: String,
    shape: scad::rebuild::Shape,
}

impl Part {
    fn new(kind: &str, inputs: Value) -> Self {
        let mut model = Model::empty();
        let (name, shape) = scad::rebuild::create_primitive(&mut model, kind, inputs).unwrap();
        Part {
            model,
            name,
            shape: Rc::new(shape),
        }
    }

    fn block() -> Self {
        Self::new(
            "box",
            json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
        )
    }

    /// The face furthest along `axis`.
    fn face(&self, axis: usize) -> u32 {
        (0..occt::faces(&self.shape).unwrap().len() as u32)
            .max_by(|a, b| {
                let at = |i: &u32| occt::face_fingerprint(&self.shape, *i).unwrap().center[axis];
                at(a).total_cmp(&at(b))
            })
            .unwrap()
    }

    /// Drills the top face of a copy of the part, as the window does: the result, with what the step reported.
    fn drill(&self, extra: Value) -> Result<(Part, Option<Value>), String> {
        let mut inputs = json!({ "style": "simple", "depth_mode": "through", "diameter": "6 mm" });
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let mut model = self.model.clone();
        let picked = PickedFace {
            name: &self.name,
            shape: &self.shape,
            index: self.face(2),
        };
        let (shape, note) =
            scad::rebuild::create_noted_face_feature(&mut model, picked, "hole", inputs, None)?;
        Ok((
            Part {
                model,
                name: self.name.clone(),
                shape: Rc::new(shape),
            },
            note,
        ))
    }

    fn volume(&self) -> f64 {
        occt::volume(&self.shape)
    }

    /// The middles of the round holes cut down into the part, at their lower ends, to 0.001 mm, in order.
    fn holes(&self) -> Vec<[i64; 2]> {
        let mut found: Vec<[i64; 2]> = (0..occt::faces(&self.shape).unwrap().len() as u32)
            .filter_map(|i| {
                let face = occt::sub_face(&self.shape, i).unwrap();
                let data = occt::cylinder_data(&face).unwrap();
                (data.cylindrical && data.internal).then(|| {
                    [
                        (data.origin[0] * 1000.0).round() as i64,
                        (data.origin[1] * 1000.0).round() as i64,
                    ]
                })
            })
            .collect();
        found.sort();
        // One hole can show as two faces, split where it breaks out of an edge.
        found.dedup();
        found
    }

    fn inputs(&self) -> Value {
        self.model.payload["features"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["inputs"]
            .clone()
    }
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-3
}

/// The face's own two directions and middle, as a preview reports them: a world point on the face as the hole's two
/// numbers.
fn on_face(part: &Part, world: [f64; 3]) -> Value {
    let (_, note) = part.drill(json!({ "spots": true })).unwrap();
    let frame = &note.unwrap()["joints"];
    let along = |key: &str| {
        (0..3)
            .map(|i| {
                (world[i] - frame["origin"][i].as_f64().unwrap()) * frame[key][i].as_f64().unwrap()
            })
            .sum::<f64>()
    };
    json!([along("u"), along("v")])
}

#[test]
fn a_new_hole_goes_in_the_middle_of_the_face_wherever_it_was_clicked() {
    let part = Part::block();
    let (drilled, _) = part.drill(json!({ "click": [35.0, 26.0, 20.0] })).unwrap();
    assert_eq!(drilled.holes(), [[20_000, 15_000]]);
    let saved = drilled.inputs();
    assert_eq!(saved["positions"], json!([[0.0, 0.0]]));
    assert!(
        saved.get("click").is_none() && saved.get("position").is_none(),
        "{saved}"
    );
    assert!(close(drilled.volume(), 24000.0 - PI * 9.0 * 20.0));
}

#[test]
fn on_a_ring_whose_middle_is_empty_the_hole_goes_where_it_was_clicked() {
    let part = Part::new(
        "tube",
        json!({ "outer_radius": "20 mm", "inner_radius": "10 mm", "height": "10 mm" }),
    );
    let (drilled, _) = part
        .drill(json!({ "click": [15.0, 0.0, 10.0], "diameter": "4 mm" }))
        .unwrap();
    let found = drilled.holes();
    assert!(found.contains(&[15_000, 0]), "{found:?}");
    assert!(close(part.volume() - drilled.volume(), PI * 4.0 * 10.0));
    // Without a click, there's nowhere sensible to put it.
    let error = part.drill(json!({})).err().unwrap();
    assert!(error.contains("Click where the hole should go"), "{error}");
}

#[test]
fn one_step_drills_several_places() {
    let part = Part::block();
    let places = json!([
        on_face(&part, [10.0, 10.0, 20.0]),
        on_face(&part, [30.0, 20.0, 20.0])
    ]);
    let (drilled, _) = part.drill(json!({ "positions": places })).unwrap();
    assert_eq!(drilled.holes(), [[10_000, 10_000], [30_000, 20_000]]);
    assert!(close(drilled.volume(), 24000.0 - 2.0 * PI * 9.0 * 20.0));
    assert_eq!(drilled.model.steps().len(), 2);
}

#[test]
fn a_hole_saved_with_a_point_in_space_is_drilled_there_as_before() {
    let part = Part::block();
    let (drilled, _) = part
        .drill(json!({ "position": [10.0, 8.0, 20.0] }))
        .unwrap();
    assert_eq!(drilled.holes(), [[10_000, 8_000]]);
    assert!(drilled.inputs().get("positions").is_none());
}

#[test]
fn a_preview_rates_each_place_and_apply_refuses_the_ones_that_cannot_be_drilled() {
    let part = Part::block();
    // Fine; breaking out of the edge; 0.5 mm from it; off the face; and on top of the first.
    let places: Vec<Value> = [
        [20.0, 15.0],
        [39.0, 15.0],
        [20.0, 26.5],
        [50.0, 15.0],
        [20.0, 15.0],
    ]
    .map(|[x, y]| on_face(&part, [x, y, 20.0]))
    .into();
    let (previewed, note) = part
        .drill(json!({ "positions": places, "spots": true }))
        .unwrap();
    let note = note.unwrap()["joints"].clone();
    let spots = note["spots"].as_array().unwrap();
    let rated: Vec<&str> = spots
        .iter()
        .map(|spot| spot["status"].as_str().unwrap())
        .collect();
    assert_eq!(
        rated,
        ["ok", "thin", "thin", "invalid", "invalid"],
        "{note}"
    );
    let why = |i: usize| spots[i]["why"].as_str().unwrap();
    assert!(why(1).contains("breaks out of the face"), "{}", why(1));
    assert!(why(2).contains("under 0.8 mm"), "{}", why(2));
    assert!(why(3).contains("off the face"), "{}", why(3));
    assert!(why(4).contains("same place as hole 1"), "{}", why(4));
    assert_eq!(note["footprint"], json!([6.0, 6.0]));
    assert_eq!(note["byHand"], true);
    let number = |i: usize| note["extent"][i].as_f64().unwrap();
    let mut sides = [number(2) - number(0), number(3) - number(1)];
    sides.sort_by(f64::total_cmp);
    assert!(close(sides[0], 30.0) && close(sides[1], 40.0), "{note}");
    // The preview drilled the ones it can: the two warned about too, not the two off or on top.
    assert_eq!(previewed.holes().len(), 3, "{:?}", previewed.holes());
    // Apply says the same about the first it can't drill, and changes nothing.
    let error = part.drill(json!({ "positions": places })).err().unwrap();
    assert!(error.contains("Hole 4 is off the face"), "{error}");
}

#[test]
fn history_moves_the_holes_and_the_steps_after_them_rebuild() {
    let part = Part::block();
    let (mut drilled, _) = part.drill(json!({})).unwrap();
    let mut shown: HashMap<String, scad::rebuild::Shape> = HashMap::new();
    let id = drilled.model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    shown.insert(id.clone(), drilled.shape.clone());
    // A later step on the part.
    let edges = occt::edge_fingerprints(&drilled.shape).unwrap();
    let corner = (0..edges.len())
        .min_by(|a, b| {
            let far = |i: &usize| {
                let c = &edges[*i].curve.center;
                (c[0] * c[0]) + (c[1] * c[1]) + (c[2] - 10.0).powi(2)
            };
            far(a).total_cmp(&far(b))
        })
        .unwrap() as u32;
    let report = drilled
        .model
        .add_edge_finish("fillet", &drilled.name, &[corner], "2 mm", &[], &shown)
        .unwrap();
    shown.insert(id.clone(), report.bodies[0].shape.clone().unwrap());
    let steps = drilled.model.steps();
    let hole = steps
        .iter()
        .find(|step| step.kind == "hole")
        .unwrap()
        .id
        .clone();
    let moved = json!([
        on_face(&part, [10.0, 10.0, 20.0]),
        on_face(&part, [30.0, 20.0, 20.0])
    ])
    .to_string();
    let report = drilled
        .model
        .edit_step_settings(
            &hole,
            [("positions".to_string(), moved)].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let shape = report.bodies[0].shape.clone().unwrap();
    // Two holes now, with the rounded corner still there.
    let both = Part {
        model: drilled.model,
        name: drilled.name,
        shape,
    };
    assert_eq!(both.holes().len(), 2);
    let rounded = 2.0 * 2.0 * 20.0 * (1.0 - PI / 4.0);
    assert!(
        close(both.volume(), 24000.0 - 2.0 * PI * 9.0 * 20.0 - rounded),
        "{}",
        both.volume()
    );
}

/// The window's clicked point comes from the display mesh, which keeps coordinates to fewer digits than the model:
/// a point a ten-thousandth of a millimetre off the face is still on it.
#[test]
fn a_click_a_hair_off_the_face_still_counts() {
    let part = Part::new(
        "tube",
        json!({ "outer_radius": "20 mm", "inner_radius": "10 mm", "height": "10 mm" }),
    );
    let (drilled, _) = part
        .drill(json!({ "click": [15.0, 0.0, 10.0001], "diameter": "4 mm" }))
        .unwrap();
    assert!(
        drilled.holes().contains(&[15_000, 0]),
        "{:?}",
        drilled.holes()
    );
}

/// On a face whose middle isn't its box's (an L), the preview says where its own 0, 0 is, for the window to measure
/// from.
#[test]
fn the_preview_names_the_middle_the_numbers_are_measured_from() {
    let (_, note) = Part::block().drill(json!({ "spots": true })).unwrap();
    assert_eq!(note.unwrap()["joints"]["middle"], json!([0.0, 0.0]));
}
