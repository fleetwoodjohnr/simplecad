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
        self.drill_face(self.face(2), extra)
    }

    fn drill_face(&self, index: u32, extra: Value) -> Result<(Part, Option<Value>), String> {
        let mut inputs = json!({ "style": "simple", "depth_mode": "through", "diameter": "6 mm" });
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let mut model = self.model.clone();
        let picked = PickedFace {
            name: &self.name,
            shape: &self.shape,
            index,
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

/// A part's round faces cut inward: each one's radius, a point on its axis and the axis direction.
fn bores(part: &Part) -> Vec<(f64, [f64; 3], [f64; 3])> {
    (0..occt::faces(&part.shape).unwrap().len() as u32)
        .filter_map(|i| {
            let face = occt::sub_face(&part.shape, i).unwrap();
            let data = occt::cylinder_data(&face).unwrap();
            (data.cylindrical && data.internal).then_some((
                data.radius,
                data.origin,
                data.direction,
            ))
        })
        .collect()
}

/// Whether some bore of radius `radius` has its axis along `along` through `through`.
fn bored(part: &Part, radius: f64, through: [f64; 3], along: [f64; 3]) -> bool {
    bores(part).iter().any(|(r, point, direction)| {
        let parallel: f64 = (0..3).map(|i| direction[i] * along[i]).sum();
        let off: [f64; 3] = std::array::from_fn(|i| through[i] - point[i]);
        let on: f64 = (0..3).map(|i| off[i] * along[i]).sum();
        let miss: f64 = (0..3).map(|i| (off[i] - on * along[i]).powi(2)).sum();
        (r - radius).abs() < 1e-3 && parallel.abs() > 0.999 && miss < 1e-6
    })
}

/// The face of the part that's a cylinder of `radius`, inside (a bore) or out.
fn round_face(part: &Part, radius: f64, internal: bool) -> u32 {
    (0..occt::faces(&part.shape).unwrap().len() as u32)
        .find(|&i| {
            let data = occt::cylinder_data(&occt::sub_face(&part.shape, i).unwrap()).unwrap();
            data.cylindrical && data.internal == internal && (data.radius - radius).abs() < 1e-6
        })
        .unwrap()
}

/// On a cylinder's side the hole goes where it was clicked, straight in toward the axis, and History can move it along.
#[test]
fn a_hole_on_a_round_side_points_at_the_axis_and_moves_along_it() {
    let rod = Part::new("cylinder", json!({ "radius": "10 mm", "height": "20 mm" }));
    let side = round_face(&rod, 10.0, false);
    // Clicked on the side at +Y, 7 up.
    let (drilled, note) = rod
        .drill_face(
            side,
            json!({ "click": [0.0, 10.0, 7.0], "diameter": "4 mm", "spots": true }),
        )
        .unwrap();
    assert!(
        bored(&drilled, 2.0, [0.0, 0.0, 7.0], [0.0, 1.0, 0.0]),
        "{:?}",
        bores(&drilled)
    );
    let round = note.unwrap()["round"].clone();
    assert_eq!(round["status"], "ok", "{round}");
    assert!(
        close(round["around"].as_f64().unwrap(), 90.0)
            && close(round["along"].as_f64().unwrap(), 7.0),
        "{round}"
    );
    let (drilled, _) = rod
        .drill_face(
            side,
            json!({ "click": [0.0, 10.0, 7.0], "diameter": "4 mm" }),
        )
        .unwrap();
    let saved = drilled.inputs();
    assert!(
        saved["curved"] == true && saved.get("click").is_none(),
        "{saved}"
    );

    let mut model = drilled.model.clone();
    let id = model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let shown = HashMap::from([(id, drilled.shape.clone())]);
    let step = model.steps().pop().unwrap();
    assert!(step.face_settings.unwrap().contains_key("along"));
    let report = model
        .edit_step_settings(
            &step.id,
            [("along".to_string(), "15 mm".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    let moved = Part {
        model,
        name: drilled.name,
        shape: report.bodies[0].shape.clone().unwrap(),
    };
    assert!(
        bored(&moved, 2.0, [0.0, 0.0, 15.0], [0.0, 1.0, 0.0]),
        "{:?}",
        bores(&moved)
    );
}

/// Inside a tube's bore the hole goes outward into the wall.
#[test]
fn a_hole_inside_a_bore_goes_into_the_wall() {
    let tube = Part::new(
        "tube",
        json!({ "outer_radius": "20 mm", "inner_radius": "10 mm", "height": "20 mm" }),
    );
    let bore = round_face(&tube, 10.0, true);
    let (drilled, _) = tube
        .drill_face(bore, json!({ "click": [10.0, 0.0, 10.0], "diameter": "4 mm", "depth_mode": "blind", "depth": "5 mm" }))
        .unwrap();
    let removed = tube.volume() - drilled.volume();
    assert!(
        (removed - PI * 4.0 * 5.0).abs() < 0.03 * PI * 20.0,
        "{removed}"
    );
    assert!(
        bored(&drilled, 2.0, [0.0, 0.0, 10.0], [1.0, 0.0, 0.0]),
        "{:?}",
        bores(&drilled)
    );
}

#[test]
fn a_round_side_refuses_a_hole_too_wide_for_it_and_warns_at_its_ends() {
    let rod = Part::new("cylinder", json!({ "radius": "5 mm", "height": "20 mm" }));
    let side = round_face(&rod, 5.0, false);
    let error = rod
        .drill_face(
            side,
            json!({ "click": [5.0, 0.0, 10.0], "diameter": "12 mm" }),
        )
        .err()
        .unwrap();
    assert!(error.contains("doesn't fit a round side"), "{error}");
    let (_, note) = rod
        .drill_face(
            side,
            json!({ "click": [5.0, 0.0, 19.5], "diameter": "4 mm", "spots": true }),
        )
        .unwrap();
    let round = note.unwrap()["round"].clone();
    assert_eq!(round["status"], "thin", "{round}");
    assert!(round["why"].as_str().unwrap().contains("end"), "{round}");
    // Past the end there is nothing to drill: the preview says so, and Apply is refused with the same words.
    let past = json!({ "curved": true, "around": "0", "along": "30 mm", "diameter": "4 mm", "spots": true });
    let (_, note) = rod.drill_face(side, past).unwrap();
    assert_eq!(note.unwrap()["round"]["status"], "invalid");
    let past = json!({ "curved": true, "around": "0", "along": "30 mm", "diameter": "4 mm" });
    let error = rod.drill_face(side, past).err().unwrap();
    assert!(error.contains("off the round face"), "{error}");
}

/// A countersink in a bore keeps its width at the wall and its angle, though the drill starts inside the bore.
#[test]
fn a_countersink_inside_a_bore_keeps_its_angle() {
    let tube = Part::new(
        "tube",
        json!({ "outer_radius": "20 mm", "inner_radius": "10 mm", "height": "20 mm" }),
    );
    let bore = round_face(&tube, 10.0, true);
    let (drilled, _) = tube
        .drill_face(
            bore,
            json!({ "click": [10.0, 0.0, 10.0], "style": "countersink", "diameter": "4 mm",
            "countersink_diameter": "12 mm", "countersink_angle": "90" }),
        )
        .unwrap();
    // 5.5 mm above the hole's own axis, a 90° countersink 12 mm wide at the wall reaches 0.5 mm into it.
    let hit = occt::first_ray_hit(&drilled.shape, &[0.0, 0.0, 15.5], &[1.0, 0.0, 0.0]).unwrap();
    assert!((hit - 10.5).abs() < 0.02, "{hit}");
}

/// A bore drilled from the top has its own axis pointing down; the distance along it still counts from the bottom.
#[test]
fn the_distance_along_a_round_face_counts_from_its_lower_end() {
    let (bored_block, _) = Part::block().drill(json!({ "diameter": "12 mm" })).unwrap();
    let face = round_face(&bored_block, 6.0, true);
    let axis = occt::cylinder_data(&occt::sub_face(&bored_block.shape, face).unwrap()).unwrap();
    assert!(
        axis.direction[2] < 0.0,
        "this test needs a bore whose axis points down: {:?}",
        axis.direction
    );
    let bounds = occt::bounds(&bored_block.shape).unwrap();
    let centre = [(bounds[0] + bounds[3]) / 2.0, (bounds[1] + bounds[4]) / 2.0];
    let click = [centre[0] + 6.0, centre[1], bounds[2] + 3.0];
    let (crossed, _) = bored_block
        .drill_face(face, json!({ "click": click, "diameter": "3 mm" }))
        .unwrap();
    assert_eq!(crossed.inputs()["along"], "3 mm", "{}", crossed.inputs());
    assert!(
        bored(
            &crossed,
            1.5,
            [centre[0], centre[1], bounds[2] + 3.0],
            [1.0, 0.0, 0.0]
        ),
        "{:?}",
        bores(&crossed)
    );
}

/// One hole, moved off the face: the preview still answers, with its rating and the part undrilled.
#[test]
fn a_preview_with_nothing_to_drill_still_rates() {
    let (same, note) = Part::block()
        .drill(json!({ "positions": [[100.0, 0.0]], "spots": true }))
        .unwrap();
    assert_eq!(note.unwrap()["joints"]["spots"][0]["status"], "invalid");
    assert!((same.volume() - 24_000.0).abs() < 1e-6);
}

/// The other styles drill on round sides too: a recess and a printed thread, each leaving one sound part.
#[test]
fn round_sides_take_recessed_and_threaded_holes() {
    let tube = Part::new(
        "tube",
        json!({ "outer_radius": "20 mm", "inner_radius": "10 mm", "height": "20 mm" }),
    );
    for (face, x) in [
        (round_face(&tube, 20.0, false), 20.0),
        (round_face(&tube, 10.0, true), 10.0),
    ] {
        let place = json!({ "click": [x, 0.0, 10.0], "diameter": "6 mm" });
        let (plain, _) = tube.drill_face(face, place.clone()).unwrap();
        for style in ["counterbore", "threaded"] {
            let mut settings = place.clone();
            settings["style"] = json!(style);
            let (made, _) = tube
                .drill_face(face, settings)
                .unwrap_or_else(|error| panic!("{style} at {x}: {error}"));
            assert_eq!(occt::solid_count(&made.shape), 1, "{style} at {x}");
            let (removed, bore) = (
                tube.volume() - made.volume(),
                tube.volume() - plain.volume(),
            );
            assert!(
                removed > 0.6 * bore && removed < 4.0 * bore,
                "{style} at {x}: {removed} against {bore}"
            );
        }
    }
}

impl Part {
    /// The part turned by a Rotate step of its own, `angle` degrees about `axis`.
    fn turned(&self, axis: [f64; 3], angle: f64) -> Part {
        let mut model = self.model.clone();
        let inputs = json!({ "axis": axis, "angle": angle, "pivot": [0.0, 0.0, 0.0] });
        let shape =
            scad::rebuild::create_transform(&mut model, &self.name, &self.shape, "Rotate", inputs)
                .unwrap();
        Part {
            model,
            name: self.name.clone(),
            shape: Rc::new(shape),
        }
    }

    /// History's Edit of the Rotate step: the part as it is rebuilt at `angle`.
    fn turn_again(&self, shown: &Part, angle: &str) -> Part {
        let mut model = shown.model.clone();
        let rotate = model
            .steps()
            .into_iter()
            .find(|step| step.name.starts_with("Rotate"))
            .unwrap();
        let id = model.payload["bodies"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let on_screen = HashMap::from([(id, shown.shape.clone())]);
        let report = model
            .edit_step_settings(
                &rotate.id,
                [("angle".to_string(), angle.to_string())].into(),
                &[],
                &on_screen,
            )
            .unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        Part {
            model,
            name: self.name.clone(),
            shape: report.bodies[0].shape.clone().unwrap(),
        }
    }
}

/// A point turned back by `angle` degrees about the Z axis.
fn unturned([x, y, z]: [f64; 3], angle: f64) -> [f64; 3] {
    let (sin, cos) = (-angle).to_radians().sin_cos();
    [x * cos - y * sin, x * sin + y * cos, z]
}

#[test]
fn a_hole_on_a_flat_face_turns_with_the_part() {
    let block = Part::block().turned([0.0, 0.0, 1.0], 30.0);
    let (drilled, _) = block.drill(json!({ "positions": [[10.0, 4.0]] })).unwrap();
    let place = |part: &Part, angle: f64| {
        let (_, point, _) = bores(part)[0];
        let at = unturned(point, angle);
        [at[0], at[1]]
    };
    let before = place(&drilled, 30.0);
    let after = place(&block.turn_again(&drilled, "75"), 75.0);
    assert!(
        (before[0] - after[0]).hypot(before[1] - after[1]) < 1e-6,
        "{before:?} {after:?}"
    );
}

#[test]
fn a_hole_in_a_round_side_turns_with_the_part() {
    let rod = Part::new("cylinder", json!({ "radius": "10 mm", "height": "20 mm" }))
        .turned([0.0, 0.0, 1.0], 30.0);
    let (drilled, _) = rod
        .drill_face(
            round_face(&rod, 10.0, false),
            json!({ "click": [0.0, 10.0, 7.0], "diameter": "4 mm" }),
        )
        .unwrap();
    let turned = rod.turn_again(&drilled, "60");
    // A further 30°: the hole that faced +Y now faces 120° from +X.
    let (sin, cos) = 120.0_f64.to_radians().sin_cos();
    assert!(
        bored(&turned, 2.0, [0.0, 0.0, 7.0], [cos, sin, 0.0]),
        "{:?}",
        bores(&turned)
    );
}

/// Turned upside down, the hole stays at the same end of the part, which is now the top.
#[test]
fn a_hole_in_a_round_side_stays_at_its_end_when_the_part_is_turned_over() {
    let rod = Part::new("cylinder", json!({ "radius": "10 mm", "height": "20 mm" }))
        .turned([1.0, 0.0, 0.0], 0.0);
    let (drilled, _) = rod
        .drill_face(
            round_face(&rod, 10.0, false),
            json!({ "click": [10.0, 0.0, 5.0], "diameter": "4 mm" }),
        )
        .unwrap();
    // Turned over about X through the origin, the rod runs from -20 to 0 and that spot is 15 up from its lower end.
    let over = rod.turn_again(&drilled, "180");
    assert!(
        bored(&over, 2.0, [0.0, 0.0, -5.0], [1.0, 0.0, 0.0]),
        "{:?}",
        bores(&over)
    );
}

/// A hole saved the old way, as a point in the model, shows where it is on its face when History asks, and putting it
/// at that place on the face leaves the part exactly as it was.
#[test]
fn a_hole_saved_the_old_way_shows_its_place_and_converts_without_changing() {
    let (old, _) = Part::block()
        .drill(json!({ "position": [25.0, 10.0, 20.0], "diameter": "6 mm", "depth_mode": "blind", "depth": "8 mm" }))
        .unwrap();
    assert!(old.inputs().get("positions").is_none() && old.inputs()["position"].is_array());
    let id = old.model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let shown = HashMap::from([(id, old.shape.clone())]);
    let hole = old
        .model
        .steps()
        .into_iter()
        .find(|step| step.kind == "hole")
        .unwrap()
        .id;
    let edit = |changes: &[(&str, String)]| {
        let mut model = old.model.clone();
        let changes = changes
            .iter()
            .map(|(key, value)| (key.to_string(), value.clone()))
            .collect();
        let report = model
            .edit_step_settings(&hole, changes, &[], &shown)
            .unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        (model, report)
    };

    // History asks how its place rates: one place, where the point lies on the face.
    let (_, report) = edit(&[("spots", "true".into())]);
    let note = report.notes[&hole]["joints"].clone();
    assert_eq!(note["spots"].as_array().unwrap().len(), 1, "{note}");
    let spot = &note["spots"][0];
    assert_eq!(spot["status"], "ok", "{spot}");
    for (axis, value) in [25.0, 10.0, 20.0].into_iter().enumerate() {
        assert!(close(spot["at"][axis].as_f64().unwrap(), value), "{spot}");
    }

    // At that place on the face: the same part, now saved as places on the face.
    let (model, report) = edit(&[("positions", json!([spot["uv"]]).to_string())]);
    let converted = Part {
        model,
        name: old.name.clone(),
        shape: report.bodies[0].shape.clone().unwrap(),
    };
    assert!(
        close(converted.volume(), old.volume()),
        "{} against {}",
        converted.volume(),
        old.volume()
    );
    assert_eq!(converted.holes(), old.holes());
    assert!(
        converted.inputs().get("position").is_none() && converted.inputs()["positions"].is_array()
    );

    // A size changed in History leaves a step saved the old way as it was.
    let (model, _) = edit(&[("diameter", "4 mm".into())]);
    let step = model
        .steps()
        .into_iter()
        .find(|step| step.kind == "hole")
        .unwrap();
    assert!(!step.face_settings.unwrap().contains_key("positions"));
}

/// Drilled as they always were, a saved hole whose point is off its face is only a warning: it must not stop its
/// size being edited.
#[test]
fn an_old_hole_off_its_face_is_a_warning_not_a_block() {
    let (old, _) = Part::block()
        .drill(json!({ "position": [100.0, 0.0, 20.0] }))
        .unwrap();
    let id = old.model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let shown = HashMap::from([(id, old.shape.clone())]);
    let hole = old
        .model
        .steps()
        .into_iter()
        .find(|step| step.kind == "hole")
        .unwrap()
        .id;
    let mut model = old.model.clone();
    let report = model
        .edit_step_settings(
            &hole,
            [("spots".to_string(), "true".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    let spot = report.notes[&hole]["joints"]["spots"][0].clone();
    assert_eq!(spot["status"], "thin", "{spot}");
    assert!(
        spot["why"].as_str().unwrap().contains("off the face"),
        "{spot}"
    );
}

/// A later step that depends on a hole (here, a fillet on its rim) says so when moving the hole takes its edge away
/// or leaves it unusable, and the hole's own step still moves.
#[test]
fn moving_a_hole_names_the_later_step_that_no_longer_works() {
    let (mut drilled, _) = Part::block().drill(json!({ "diameter": "10 mm" })).unwrap();
    let id = drilled.model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut shown = HashMap::from([(id.clone(), drilled.shape.clone())]);
    // The rim of the hole on the top face: the circular edge there.
    let rim = occt::edge_fingerprints(&drilled.shape)
        .unwrap()
        .iter()
        .position(|edge| {
            edge.curve.radius > 4.9
                && edge.curve.radius < 5.1
                && (edge.curve.center[2] - 20.0).abs() < 1e-6
        })
        .unwrap() as u32;
    let report = drilled
        .model
        .add_edge_finish("fillet", &drilled.name, &[rim], "1 mm", &[], &shown)
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    shown.insert(id, report.bodies[0].shape.clone().unwrap());
    let hole = drilled
        .model
        .steps()
        .into_iter()
        .find(|step| step.kind == "hole")
        .unwrap()
        .id;
    let fillet = drilled
        .model
        .steps()
        .into_iter()
        .find(|step| step.kind == "fillet")
        .unwrap()
        .id;

    // Moved within the face, the fillet follows the rim.
    let mut model = drilled.model.clone();
    let report = model
        .edit_step_settings(
            &hole,
            [("positions".to_string(), "[[8.0, 3.0]]".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);

    // Moved over the edge of its face, the hole still moves; the fillet that was built on its rim is the step that
    // says it can't be found, and History offers to keep its shape or repair it.
    let mut model = drilled.model.clone();
    let report = model
        .edit_step_settings(
            &hole,
            [("positions".to_string(), "[[19.0, 0.0]]".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(
        !report.failures.contains_key(&hole),
        "{:?}",
        report.failures
    );
    let said = report
        .failures
        .get(&fillet)
        .expect("the fillet on the old rim reported nothing");
    assert!(said.contains("can no longer be found"), "{said}");
}
