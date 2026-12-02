//! Threads on shelled cylinders, tubes and holes (brief §10): the hollow stays, the wall is checked, one part stays
//! one part, and a refusal says what to change. New thread steps carry a mark; a saved step without it rebuilds as
//! it was made.

use scad::align::PickedFace;
use scad::document::Model;
use scad::rebuild::{Report, Shape};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::rc::Rc;

struct Part {
    model: Model,
    name: String,
    shape: Shape,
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

    /// A cylinder 30 tall, its top opened with walls `wall` thick; the bottom stays closed.
    fn shelled(radius: f64, wall: f64) -> Self {
        let mut part = Self::new(
            "cylinder",
            json!({ "radius": format!("{radius} mm"), "height": "30 mm" }),
        );
        part.add(
            part.top(),
            "shell",
            json!({ "thickness": format!("{wall} mm") }),
        );
        part
    }

    fn boxed(width: f64, depth: f64) -> Self {
        Self::new(
            "box",
            json!({ "width": format!("{width} mm"), "depth": format!("{depth} mm"), "height": "12 mm" }),
        )
    }

    fn top(&self) -> u32 {
        (0..occt::faces(&self.shape).unwrap().len() as u32)
            .max_by(|a, b| {
                let z = |i: &u32| occt::face_fingerprint(&self.shape, *i).unwrap().center[2];
                z(a).total_cmp(&z(b))
            })
            .unwrap()
    }

    fn feature(&mut self, face: u32, kind: &str, inputs: Value) -> Result<Shape, String> {
        scad::rebuild::create_face_feature(
            &mut self.model,
            PickedFace {
                name: &self.name,
                shape: &self.shape,
                index: face,
            },
            kind,
            inputs,
            None,
        )
        .map(Rc::new)
    }

    fn add(&mut self, face: u32, kind: &str, inputs: Value) {
        self.shape = self.feature(face, kind, inputs).unwrap();
    }

    /// The round face of radius `radius`, a hole when `internal`.
    fn round(&self, radius: f64, internal: bool) -> u32 {
        (0..occt::faces(&self.shape).unwrap().len() as u32)
            .find(|&i| {
                let c = occt::cylinder_data(&occt::sub_face(&self.shape, i).unwrap()).unwrap();
                c.cylindrical && (c.radius - radius).abs() < 1e-6 && c.internal == internal
            })
            .unwrap_or_else(|| panic!("no round face of radius {radius}"))
    }

    /// The window's thread settings, with `changes` over them.
    fn thread(&mut self, radius: f64, internal: bool, changes: Value) -> Result<Shape, String> {
        let mut settings = json!({ "designation": "", "clearance": "normal", "form": "printed",
            "from_end": "top", "left_hand": false, "length": "0 mm", "resize": false });
        for (key, value) in changes.as_object().unwrap() {
            settings[key] = value.clone();
        }
        let face = self.round(radius, internal);
        self.feature(face, "thread", settings)
    }

    fn saved(&self) -> &Value {
        self.model.payload["features"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()
    }

    /// Edits the step called `step` and rebuilds, `shown` being the part before the edit.
    fn edit(&mut self, step: &str, key: &str, value: &str, shown: Shape) -> Report {
        let id = self
            .model
            .steps()
            .into_iter()
            .find(|s| s.name == step)
            .unwrap()
            .id;
        let body = self.model.payload["bodies"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        self.model
            .edit_step_settings(
                &id,
                HashMap::from([(key.into(), value.into())]),
                &[],
                &HashMap::from([(body, shown)]),
            )
            .unwrap()
    }
}

fn whole(shape: &occt::Shape) {
    assert_eq!(occt::solid_count(shape), 1, "one part stays one part");
}

fn round_faces(shape: &occt::Shape) -> Vec<occt::CylinderData> {
    (0..occt::faces(shape).unwrap().len() as u32)
        .map(|i| occt::cylinder_data(&occt::sub_face(shape, i).unwrap()).unwrap())
        .filter(|c| c.cylindrical)
        .collect()
}

/// The radius of the smallest round face that is a hole: the bore, when the part is still hollow.
fn bore(shape: &occt::Shape) -> Option<f64> {
    round_faces(shape)
        .iter()
        .filter(|c| c.internal)
        .map(|c| c.radius)
        .min_by(f64::total_cmp)
}

fn refused(result: Result<Shape, String>) -> String {
    match result {
        Ok(shape) => panic!(
            "accepted: {} solid(s), {:.0} mm³",
            occt::solid_count(&shape),
            occt::volume(&shape)
        ),
        Err(error) => error,
    }
}

fn thread_steps(part: &Part) -> usize {
    part.model
        .steps()
        .iter()
        .filter(|s| s.kind == "thread")
        .count()
}

/// These gave "try a coarser size", which cuts deeper, or "worked" and left the part in two pieces or a spring.
#[test]
fn a_thread_deeper_than_the_wall_is_refused_naming_what_to_change() {
    for (radius, wall, size) in [
        (10.0, 0.6, ""),
        (15.0, 0.6, ""),
        (10.0, 1.0, ""),
        (15.0, 1.5, "P30"),
        // One solid, with 0.46 mm left behind the thread.
        (15.0, 2.0, "P30"),
    ] {
        let mut part = Part::shelled(radius, wall);
        let error = refused(part.thread(radius, false, json!({ "designation": size })));
        for needed in [
            "wall",
            "at least",
            "Shell thickness",
            "Thread depth",
            "pitch",
        ] {
            assert!(
                error.contains(needed),
                "r{radius} wall {wall}, {needed}: {error}"
            );
        }
        assert_eq!(thread_steps(&part), 0, "nothing was recorded");
    }
    // The wall P30 asks for is enough.
    let mut part = Part::shelled(15.0, 2.0);
    let error = refused(part.thread(15.0, false, json!({ "designation": "P30" })));
    let needed: f64 = error
        .split("at least ")
        .nth(1)
        .and_then(|rest| rest.split(' ').next())
        .unwrap()
        .parse()
        .unwrap();
    let mut part = Part::shelled(15.0, needed + 0.01);
    whole(
        &part
            .thread(15.0, false, json!({ "designation": "P30" }))
            .unwrap(),
    );
}

#[test]
fn a_size_that_fits_is_named_and_closest_standard_size_takes_it() {
    let mut part = Part::shelled(15.0, 1.5);
    let error = refused(part.thread(15.0, false, json!({ "designation": "P30" })));
    assert!(error.contains("M30x2 would fit"), "{error}");
    let made = part.thread(15.0, false, json!({})).unwrap();
    whole(&made);
    assert!((bore(&made).unwrap() - 13.5).abs() < 1e-6, "still hollow");
    // The step records the size it cut, and says why it isn't the closest.
    assert_eq!(part.saved()["inputs"]["designation"], "M30x2");
    let message = part.model.steps().pop().unwrap().message.unwrap();
    assert!(
        message.contains("M30x2") && message.contains("P30"),
        "{message}"
    );
}

/// The inner face of a shelled cylinder has an odd diameter: the closest size was often one this printer can't print,
/// and that was refused although a printable size fits.
#[test]
fn the_inner_face_of_a_shelled_cylinder_takes_the_closest_size_that_prints() {
    for (radius, wall) in [(7.5, 2.0), (12.5, 1.0), (7.5, 1.0), (5.0, 2.0)] {
        let mut part = Part::shelled(radius, wall);
        let made = part
            .thread(radius - wall, true, json!({}))
            .unwrap_or_else(|error| panic!("r{radius} wall {wall}: {error}"));
        whole(&made);
        assert!(bore(&made).is_some());
    }
}

#[test]
fn a_thread_that_leaves_enough_wall_keeps_the_part_whole_and_hollow() {
    for (radius, wall, internal, picked) in [
        (15.0, 3.0, false, 15.0),
        (15.0, 3.0, true, 12.0),
        (10.0, 3.0, false, 10.0),
    ] {
        for left_hand in [false, true] {
            let mut part = Part::shelled(radius, wall);
            let made = part
                .thread(picked, internal, json!({ "left_hand": left_hand }))
                .unwrap();
            whole(&made);
            assert!(bore(&made).is_some(), "still hollow");
        }
    }
}

/// A short thread from the closed end sits partly on solid; from either end, the open part decides.
#[test]
fn blind_and_through_threads_from_either_end() {
    for from_end in ["top", "bottom"] {
        let mut part = Part::shelled(15.0, 3.0);
        let length = json!({ "length": "10 mm", "from_end": from_end });
        whole(&part.thread(15.0, false, length).unwrap());
        let mut thin = Part::shelled(15.0, 1.5);
        let error = refused(thin.thread(
            15.0,
            false,
            json!({ "designation": "P30", "length": "10 mm", "from_end": from_end }),
        ));
        assert!(error.contains("wall"), "{from_end}: {error}");
        // A blind hole 8 deep in a 12 block, and one right through it.
        for depth in ["blind", "through"] {
            let mut block = Part::boxed(30.0, 30.0);
            block.add(
                block.top(),
                "hole",
                json!({ "diameter": "8 mm", "depth_mode": depth, "depth": "8 mm" }),
            );
            let made = block
                .thread(4.0, true, json!({ "length": "5 mm", "from_end": from_end }))
                .unwrap();
            whole(&made);
        }
    }
}

/// "Resize to fit" a larger size built the shaft up with a solid cylinder, which filled the hollow.
#[test]
fn resizing_a_hollow_shaft_outwards_keeps_it_hollow() {
    let mut part = Part::shelled(15.0, 3.0);
    let before = occt::volume(&part.shape);
    let made = part
        .thread(15.0, false, json!({ "designation": "M33", "resize": true }))
        .unwrap();
    whole(&made);
    assert!(
        (bore(&made).unwrap() - 12.0).abs() < 1e-6,
        "{:?}",
        bore(&made)
    );
    // A solid shaft of ⌀33 would be about 25,000 mm³; this keeps the 24 mm bore.
    let volume = occt::volume(&made);
    assert!(
        volume > before && volume < before + 4000.0,
        "{before} -> {volume}"
    );
}

/// Resizing a hole cuts it bigger, so there has to be a wall around it afterwards.
#[test]
fn resizing_a_hole_is_checked_against_what_is_around_it() {
    let mut part = Part::shelled(15.0, 3.0);
    let resize = |size: &str| json!({ "designation": size, "resize": true });
    let made = part.thread(12.0, true, resize("M27")).unwrap();
    whole(&made);
    let mut part = Part::shelled(15.0, 3.0);
    let error = refused(part.thread(12.0, true, resize("M30")));
    assert!(error.contains("wall"), "{error}");
    // A hole 5 mm from the side of a block.
    let near_the_side = || {
        let mut block = Part::boxed(30.0, 30.0);
        block.add(
            block.top(),
            "hole",
            json!({ "diameter": "8 mm", "depth_mode": "through", "position": [25.0, 15.0, 12.0] }),
        );
        block
    };
    let error = refused(near_the_side().thread(4.0, true, resize("P10")));
    assert!(error.contains("wall"), "{error}");
    // Left at its size, it is only added to.
    whole(&near_the_side().thread(4.0, true, json!({})).unwrap());
}

#[test]
fn thread_depth_can_be_set() {
    // Too deep for a 2 mm wall as it comes; a shallower one fits.
    let mut part = Part::shelled(15.0, 2.0);
    let shallow = json!({ "designation": "P30", "tooth_depth": "0.7 mm" });
    let made = part.thread(15.0, false, shallow).unwrap();
    whole(&made);
    // The root: half of 30.04 mm, less the depth.
    assert!(
        round_faces(&made)
            .iter()
            .any(|c| (c.radius - (15.02 - 0.7)).abs() < 1e-3),
        "{:?}",
        round_faces(&made)
            .iter()
            .map(|c| c.radius)
            .collect::<Vec<_>>()
    );
    // A matching part is made with the same depth.
    let spec = part.model.steps().pop().unwrap().matching_thread.unwrap();
    assert_eq!(
        spec.get("tooth_depth").map(String::as_str),
        Some("0.7 mm"),
        "{spec:?}"
    );
    for (depth, says) in [
        ("0.3 mm", "deeper Thread depth"),
        ("4 mm", "shallower Thread depth"),
    ] {
        let mut part = Part::shelled(15.0, 6.0);
        let error = refused(part.thread(
            15.0,
            false,
            json!({ "designation": "P30", "tooth_depth": depth }),
        ));
        assert!(error.contains(says), "{depth}: {error}");
    }
    // Blank is the size's own.
    let mut part = Part::shelled(15.0, 3.0);
    whole(
        &part
            .thread(15.0, false, json!({ "tooth_depth": "" }))
            .unwrap(),
    );
}

/// The round face of radius `radius`, to a thousandth.
fn has_round(shape: &occt::Shape, radius: f64) -> bool {
    round_faces(shape)
        .iter()
        .any(|c| (c.radius - radius).abs() < 1e-3)
}

/// A set depth reaches everywhere a thread is cut: edited from History, on the matching bolt and nut, and in a
/// threaded hole.
#[test]
fn a_set_thread_depth_is_cut_wherever_it_goes() {
    // Edited from History, the thread is cut again. A shaft's root is half of 30.04 mm, less the depth.
    let mut part = Part::shelled(15.0, 3.0);
    let made = part
        .thread(
            15.0,
            false,
            json!({ "designation": "P30", "tooth_depth": "0.7 mm" }),
        )
        .unwrap();
    assert!(has_round(&made, 15.02 - 0.7));
    let report = part.edit("Thread", "tooth_depth", "0.9 mm", made);
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let made = report.bodies[0].shape.as_ref().unwrap();
    assert!(has_round(made, 15.02 - 0.9) && !has_round(made, 15.02 - 0.7));
    // Blank again: the size's own.
    let made = made.clone();
    let report = part.edit("Thread", "tooth_depth", "", made);
    let made = report.bodies[0].shape.as_ref().unwrap();
    assert!(!has_round(made, 15.02 - 0.9), "{:?}", report.failures);

    // The mating parts, as the window sends them: text. The nut's teeth reach 0.7 mm in from its 30.601 mm major.
    let spec = |extra: Value| {
        let mut values = json!({ "designation": "P30", "form": "printed", "left_hand": "false",
            "clearance": "normal", "tooth_depth": "0.7 mm" });
        for (key, value) in extra.as_object().unwrap() {
            values[key] = value.clone();
        }
        values
    };
    let (_, nut) = scad::rebuild::create_primitive(
        &mut Model::empty(),
        "matching_nut",
        spec(json!({ "height": "10" })),
    )
    .unwrap();
    assert!(has_round(&nut, 30.601 / 2.0 - 0.7));
    let (_, bolt) = scad::rebuild::create_primitive(
        &mut Model::empty(),
        "matching_bolt",
        spec(json!({ "length": "20" })),
    )
    .unwrap();
    assert!(has_round(&bolt, 15.02 - 0.7));

    // A threaded hole: 10.601 mm major.
    let mut block = Part::boxed(30.0, 30.0);
    block.add(
        block.top(),
        "hole",
        json!({ "style": "threaded", "designation": "P10", "clearance": "normal", "form": "printed",
            "from_end": "top", "left_hand": false, "depth_mode": "through", "thread_length": "0 mm",
            "diameter": "10 mm", "tooth_depth": "0.65 mm" }),
    );
    assert!(
        has_round(&block.shape, 10.601 / 2.0 - 0.65),
        "{:?}",
        round_faces(&block.shape)
            .iter()
            .map(|c| c.radius)
            .collect::<Vec<_>>()
    );
}

/// A thinner shell, edited in afterwards, is checked again: the thread step fails and says why. A step saved before
/// the check has no mark and rebuilds as it was made.
#[test]
fn only_marked_steps_are_checked_when_they_rebuild() {
    for marked in [true, false] {
        let mut part = Part::shelled(15.0, 3.0);
        let before = part.shape.clone();
        let made = part
            .thread(15.0, false, json!({ "designation": "P30" }))
            .unwrap();
        assert_eq!(part.saved()["inputs"]["wall_check"], true);
        if !marked {
            let inputs = &mut part.model.payload["features"][2]["inputs"];
            inputs
                .as_object_mut()
                .unwrap()
                .remove("wall_check")
                .unwrap();
        }
        drop(before);
        let report = part.edit("Shell", "thickness", "1.5 mm", made);
        let failures: Vec<&String> = report.failures.values().collect();
        if marked {
            assert_eq!(failures.len(), 1, "{failures:?}");
            assert!(failures[0].contains("wall"), "{failures:?}");
        } else {
            assert!(failures.is_empty(), "{failures:?}");
            // As 0.6.0 built it.
            let volume = occt::volume(report.bodies[0].shape.as_ref().unwrap());
            assert!((volume - 2341.0).abs() < 2.0, "{volume}");
        }
    }
}

/// Threaded Connection cuts its shaft the same way, so a hollow shaft's wall counts there too.
#[test]
fn a_threaded_connection_checks_the_shaft_wall() {
    let connect = |designation: &str| {
        let mut shaft = Part::shelled(15.0, 1.5);
        let outer = shaft.round(15.0, false);
        let (tube, ring) = scad::rebuild::create_primitive(
            &mut shaft.model,
            "tube",
            json!({ "outer_radius": "20 mm", "inner_radius": "15 mm", "height": "20 mm" }),
        )
        .unwrap();
        let ring: Shape = Rc::new(ring);
        let inner = (0..occt::faces(&ring).unwrap().len() as u32)
            .find(|&i| {
                let c = occt::cylinder_data(&occt::sub_face(&ring, i).unwrap()).unwrap();
                c.cylindrical && c.internal
            })
            .unwrap();
        let shown: HashMap<String, Shape> = shaft.model.payload["bodies"]
            .as_array()
            .unwrap()
            .iter()
            .map(|body| {
                let shape = if body["name"] == tube.as_str() {
                    ring.clone()
                } else {
                    shaft.shape.clone()
                };
                (body["id"].as_str().unwrap().to_owned(), shape)
            })
            .collect();
        shaft.model.add_threaded_connection(
            (&shaft.name, outer),
            (&tube, inner),
            json!({ "designation": designation, "clearance": "normal", "form": "printed", "length": "0" }),
            &[],
            &shown,
        )
    };
    let error = match connect("P30") {
        Ok(report) => panic!("accepted: {:?}", report.failures),
        Err(error) => error,
    };
    assert!(
        error.contains("wall") && error.contains("M30x2 would fit"),
        "{error}"
    );
    // The connection's panel has no Thread depth.
    assert!(!error.contains("Thread depth"), "{error}");
    let report = connect("").unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    for body in &report.bodies {
        whole(body.shape.as_ref().unwrap());
    }
}

#[test]
fn solid_shafts_tubes_and_holes_thread_as_before() {
    let mut shaft = Part::new("cylinder", json!({ "radius": "15 mm", "height": "30 mm" }));
    whole(&shaft.thread(15.0, false, json!({})).unwrap());
    assert_eq!(shaft.saved()["inputs"]["designation"], "P30");
    assert!(shaft.model.steps().pop().unwrap().message.is_none());
    let mut tube = Part::new(
        "tube",
        json!({ "outer_radius": "15 mm", "inner_radius": "10 mm", "height": "30 mm" }),
    );
    whole(&tube.thread(15.0, false, json!({})).unwrap());
    let mut block = Part::boxed(30.0, 30.0);
    block.add(block.top(), "hole", json!({ "diameter": "8 mm" }));
    whole(&block.thread(4.0, true, json!({})).unwrap());
}
