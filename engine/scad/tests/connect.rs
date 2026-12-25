//! Connect (brief §6) finds where two parts could join: touching flat faces, or a shaft in a hole.

use scad::connect::{contact_faces, round_fits, threaded_faces};
use scad::document::Model;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::rc::Rc;

fn moved(shape: &occt::Shape, by: [f64; 3]) -> occt::UniquePtr<occt::Shape> {
    occt::transform_shape(shape, &occt::trsf_translation(&by), true).unwrap()
}

fn center(shape: &occt::Shape, face: u32) -> [f64; 3] {
    occt::faces(shape).unwrap()[face as usize].center
}

type Shown = HashMap<String, scad::rebuild::Shape>;

/// Two boxes made in a model, with their shapes as the window shows them, and their names.
fn two_boxes(first: Value, second: Value) -> (Model, Shown, Vec<String>) {
    let mut model = Model::empty();
    let mut shown = HashMap::new();
    let mut names = Vec::new();
    for inputs in [first, second] {
        let (name, shape) = scad::rebuild::create_primitive(&mut model, "box", inputs).unwrap();
        let id = model.payload["bodies"].as_array().unwrap().last().unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        shown.insert(id, Rc::new(shape));
        names.push(name);
    }
    (model, shown, names)
}

fn shown_by_name(model: &Model, shown: &Shown, name: &str) -> scad::rebuild::Shape {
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

/// A snap tab with the window's defaults on faces `a` and `b` of two boxes made from `first` and `second`, left where
/// they are.
fn snap_tab(first: Value, second: Value, a: u32, b: u32) -> Result<(), String> {
    let (mut model, shown, names) = two_boxes(first, second);
    let inputs = json!({ "style": "snap_tab", "male": "a", "size": "medium", "retention": "standard",
        "material": "petg", "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3",
        "min_wall": "0.8", "lead_in": "0.4", "count": 0, "spacing": "80", "edge_offset": "1", "seat": false });
    let report = model.add_clip_joint((&names[0], a), (&names[1], b), inputs, &[], &shown)?;
    match report.failures.values().next() {
        Some(error) => Err(error.clone()),
        None => Ok(()),
    }
}

/// A 40 × 30 × 20 box, and a 20 × 20 × 10 one against its right side.
#[test]
fn touching_faces_are_found_and_the_pair_takes_a_clip() {
    let big = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let small = moved(&occt::make_box(20.0, 20.0, 10.0).unwrap(), [40.0, 5.0, 5.0]);
    let found = contact_faces(&small, &big).unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    assert!((found[0].area - 200.0).abs() < 0.5, "{found:?}");
    assert!((center(&small, found[0].a)[0] - 40.0).abs() < 1e-6);
    assert!((center(&big, found[0].b)[0] - 40.0).abs() < 1e-6);
    // The pair the finder names is one a joint can be cut on, where the parts stand.
    snap_tab(
        json!({ "width": "20 mm", "depth": "20 mm", "height": "10 mm", "x": "40 mm", "y": "5 mm", "z": "5 mm" }),
        json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
        found[0].a,
        found[0].b,
    )
    .unwrap();
}

/// Apart, back to back or only touching along a sliver: nothing is suggested.
#[test]
fn faces_that_do_not_meet_are_not_suggested() {
    let big = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let apart = moved(&occt::make_box(20.0, 20.0, 10.0).unwrap(), [41.0, 5.0, 5.0]);
    assert!(contact_faces(&apart, &big).unwrap().is_empty());
    // Their faces on x = 40 face the same way, side by side in y: they don't meet.
    let beside = moved(
        &occt::make_box(10.0, 10.0, 10.0).unwrap(),
        [30.0, 40.0, 0.0],
    );
    assert!(contact_faces(&beside, &big).unwrap().is_empty());
    // Touching over 0.02 × 10 mm only.
    let sliver = moved(
        &occt::make_box(10.0, 10.0, 10.0).unwrap(),
        [40.0, 29.98, 0.0],
    );
    assert!(contact_faces(&sliver, &big).unwrap().is_empty());
}

/// Two contacts: the larger first. A face with a hole through it counts only what is there.
#[test]
fn the_largest_contact_comes_first_and_holes_do_not_count() {
    // An L: a base and a wall on its end. A block sits in the corner, touching both.
    let base = occt::make_box(40.0, 20.0, 5.0).unwrap();
    let wall = moved(&occt::make_box(5.0, 20.0, 30.0).unwrap(), [0.0, 0.0, 5.0]);
    let mut both = occt::shapes_new();
    occt::shapes_push(both.pin_mut(), &wall);
    let l = occt::combine(0, &base, &both, 0.0).unwrap();
    let block = moved(&occt::make_box(30.0, 20.0, 10.0).unwrap(), [5.0, 0.0, 5.0]);
    let found = contact_faces(&block, &l).unwrap();
    assert_eq!(found.len(), 2, "{found:?}");
    assert!(
        (found[0].area - 600.0).abs() < 0.5 && (found[1].area - 200.0).abs() < 0.5,
        "{found:?}"
    );
    // A hole 10 across through the block's bottom takes its share off the contact.
    let drill = moved(&occt::make_cylinder(5.0, 20.0).unwrap(), [20.0, 10.0, 0.0]);
    let mut tools = occt::shapes_new();
    occt::shapes_push(tools.pin_mut(), &drill);
    let holed = occt::combine(1, &block, &tools, 0.0).unwrap();
    let found = contact_faces(&holed, &l).unwrap();
    let hole = std::f64::consts::PI * 25.0;
    assert!((found[0].area - (600.0 - hole)).abs() < 1.0, "{found:?}");
}

#[test]
fn a_shaft_in_a_hole_on_one_axis_is_found() {
    let shaft = occt::make_cylinder(10.0, 30.0).unwrap();
    let tube = moved(
        &occt::make_tube(16.0, 10.3, 20.0).unwrap(),
        [0.0, 0.0, 15.0],
    );
    let found = threaded_faces(&shaft, &tube).unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    let (a, b) = found[0];
    let data = |s: &occt::Shape, f| occt::cylinder_data(&occt::sub_face(s, f).unwrap()).unwrap();
    assert!(!data(&shaft, a).internal && data(&tube, b).internal);
    // Either way round.
    assert_eq!(threaded_faces(&tube, &shaft).unwrap(), vec![(b, a)]);
    // Off the axis, past the end, or far too big a hole: not suggested.
    assert!(
        threaded_faces(&shaft, &moved(&tube, [2.0, 0.0, 0.0]))
            .unwrap()
            .is_empty()
    );
    assert!(
        threaded_faces(&shaft, &moved(&tube, [0.0, 0.0, 20.0]))
            .unwrap()
            .is_empty()
    );
    let wide = moved(
        &occt::make_tube(20.0, 14.0, 20.0).unwrap(),
        [0.0, 0.0, 15.0],
    );
    assert!(threaded_faces(&shaft, &wide).unwrap().is_empty());
}

/// Every clip and rail joint Connect offers, with its starting settings, between two blocks sharing a 60 × 30 face:
/// both parts are cut or grown, and assembled they don't overlap.
#[test]
fn every_gallery_clip_changes_both_parts_and_assembles_without_overlap() {
    let base = json!({ "male": "a", "size": "medium", "retention": "standard", "material": "petg",
        "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3", "min_wall": "0.8",
        "lead_in": "0.4", "count": 0, "spacing": "80", "edge_offset": "1", "seat": false });
    let rails = json!({ "rails": 2, "insertion": "", "female_mode": "auto", "stop": true, "detent": true,
        "rail_width": "8", "rail_height": "3", "rail_angle": "15", "rail_length": "0" });
    // As ConnectPanel's JOINTS give them.
    for (name, extra) in [
        ("Snap tab", json!({ "style": "snap_tab" })),
        (
            "Retaining clip",
            json!({ "style": "snap_tab", "retention": "firm", "removal_angle": "60" }),
        ),
        ("Tab & slot", json!({ "style": "tab_slot" })),
        ("Printed connector", json!({ "style": "connector" })),
        (
            "Dovetail",
            json!({ "style": "dovetail", "clearance_preset": "sliding", "clearance": "0.3", "slide": rails }),
        ),
        (
            "T-rail",
            json!({ "style": "t_rail", "clearance_preset": "sliding", "clearance": "0.3", "slide": rails }),
        ),
        (
            "Tongue & groove",
            json!({ "style": "tongue_groove", "clearance_preset": "sliding", "clearance": "0.3", "slide": rails }),
        ),
    ] {
        let mut inputs = base.clone();
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let (mut model, shown, names) = two_boxes(
            json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let pair = contact_faces(&a, &b).unwrap()[0];
        let before = [occt::volume(&a), occt::volume(&b)];
        let report = model
            .add_clip_joint(
                (&names[0], pair.a),
                (&names[1], pair.b),
                inputs,
                &[],
                &shown,
            )
            .unwrap_or_else(|error| panic!("{name}: {error}"));
        assert!(report.failures.is_empty(), "{name}: {:?}", report.failures);
        let after: Vec<Rc<occt::UniquePtr<occt::Shape>>> = names
            .iter()
            .map(|n| {
                report
                    .bodies
                    .iter()
                    .find(|body| &body.name == n)
                    .unwrap()
                    .shape
                    .clone()
                    .unwrap()
            })
            .collect();
        for (i, shape) in after.iter().enumerate() {
            assert!(
                (occt::volume(shape) - before[i]).abs() > 1.0,
                "{name}: part {i} is unchanged"
            );
        }
        if name == "Retaining clip" {
            // The steeper ramp reaches the saved step, and the tab it cuts differs from a firm snap tab's.
            let step = model.payload["features"]
                .as_array()
                .unwrap()
                .last()
                .unwrap();
            assert_eq!(step["inputs"]["removal_angle"], "60");
            let firm = clipped_volume(json!({ "style": "snap_tab", "retention": "firm" }), &base);
            assert!((occt::volume(&after[0]) - firm).abs() > 1e-3, "{firm}");
        }
        let mut other = occt::shapes_new();
        occt::shapes_push(other.pin_mut(), &after[1]);
        let overlap = occt::combine(2, &after[0], &other, 0.0)
            .map(|shape| occt::volume(&shape))
            .unwrap_or(0.0);
        assert!(overlap < 0.01, "{name}: {overlap} mm³ overlap");
    }
}

/// The first block's volume after joining the gallery's two blocks with `base` and `extra`.
fn clipped_volume(extra: Value, base: &Value) -> f64 {
    let mut inputs = base.clone();
    for (key, value) in extra.as_object().unwrap() {
        inputs[key] = value.clone();
    }
    let (mut model, shown, names) = two_boxes(
        json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
        json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
    );
    let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
    let pair = contact_faces(&a, &b).unwrap()[0];
    let report = model
        .add_clip_joint(
            (&names[0], pair.a),
            (&names[1], pair.b),
            inputs,
            &[],
            &shown,
        )
        .unwrap();
    let body = report
        .bodies
        .iter()
        .find(|body| body.name == names[0])
        .unwrap();
    occt::volume(body.shape.as_ref().unwrap())
}

/// The clip styles SimpleCAD already had, as they built before Peg & hole was added: each part's volume and face
/// count. New styles must not change them.
#[test]
fn the_existing_clip_styles_build_as_before() {
    type Parts = &'static [(&'static str, f64, usize)];
    let recorded: &[(&str, &str, Parts)] = &[
        (
            "snap_tab",
            "small",
            &[("Box", 36152.5210, 171), ("Box2", 71734.8083, 71)],
        ),
        (
            "snap_tab",
            "medium",
            &[("Box", 36452.2083, 171), ("Box2", 71283.9521, 71)],
        ),
        (
            "snap_tab",
            "large",
            &[("Box", 37188.1678, 166), ("Box2", 70210.0496, 71)],
        ),
        (
            "tab_slot",
            "small",
            &[("Box", 36442.6131, 61), ("Box2", 71486.8906, 81)],
        ),
        (
            "tab_slot",
            "medium",
            &[("Box", 36985.1570, 61), ("Box2", 70897.9915, 81)],
        ),
        (
            "tab_slot",
            "large",
            &[("Box", 38698.9617, 61), ("Box2", 69075.1859, 81)],
        ),
        (
            "connector",
            "small",
            &[
                ("Box", 35734.8083, 71),
                ("Box2", 71734.8083, 71),
                ("Clip", 61.0084, 62),
                ("Clip2", 61.0084, 62),
                ("Clip3", 61.0084, 62),
                ("Clip4", 61.0084, 62),
                ("Clip5", 61.0084, 62),
            ],
        ),
        (
            "connector",
            "medium",
            &[
                ("Box", 35283.9521, 71),
                ("Box2", 71283.9521, 71),
                ("Clip", 180.8833, 62),
                ("Clip2", 180.8833, 62),
                ("Clip3", 180.8833, 62),
                ("Clip4", 180.8833, 62),
                ("Clip5", 180.8833, 62),
            ],
        ),
        (
            "connector",
            "large",
            &[
                ("Box", 34210.0496, 71),
                ("Box2", 70210.0496, 71),
                ("Clip", 475.2671, 60),
                ("Clip2", 475.2671, 60),
                ("Clip3", 475.2671, 60),
                ("Clip4", 475.2671, 60),
                ("Clip5", 475.2671, 60),
            ],
        ),
    ];
    for &(style, size, expected) in recorded {
        let mut inputs = json!({ "male": "a", "size": size, "retention": "standard", "material": "petg",
            "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3", "min_wall": "0.8",
            "lead_in": "0.4", "count": 0, "spacing": "30", "edge_offset": "1", "seat": false });
        inputs["style"] = json!(style);
        let (mut model, shown, names) = two_boxes(
            json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let pair = contact_faces(&a, &b).unwrap()[0];
        let report = model
            .add_clip_joint(
                (&names[0], pair.a),
                (&names[1], pair.b),
                inputs,
                &[],
                &shown,
            )
            .unwrap();
        assert_eq!(report.bodies.len(), expected.len(), "{style} {size}");
        for &(name, volume, faces) in expected {
            let body = report.bodies.iter().find(|body| body.name == name).unwrap();
            let shape = body.shape.as_ref().unwrap();
            let found = (occt::volume(shape), occt::faces(shape).unwrap().len());
            assert!(
                (found.0 - volume).abs() < 1e-3 && found.1 == faces,
                "{style} {size} {name}: {found:?}, was ({volume}, {faces})"
            );
        }
    }
}

/// Peg & hole between two blocks sharing a face: each peg stands out of the first part into its hole in the second.
/// Assembled, a snug one has no overlap and starts to bind when shifted past half its clearance; a press fit overlaps
/// by the ring the hole is made smaller by.
#[test]
fn peg_and_hole_fit_to_their_clearance() {
    let joined = |fit: &str| {
        let inputs = json!({ "style": "peg", "male": "a", "size": "medium", "retention": "standard", "material": "petg",
            "clearance": fit, "clearance_preset": fit, "depth_clearance": "0.3", "min_wall": "0.8", "lead_in": "0.4",
            "count": 2, "spacing": "80", "edge_offset": "1", "seat": false });
        let (mut model, shown, names) = two_boxes(
            json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let before = [occt::volume(&a), occt::volume(&b)];
        let pair = contact_faces(&a, &b).unwrap()[0];
        let report = model
            .add_clip_joint(
                (&names[0], pair.a),
                (&names[1], pair.b),
                inputs,
                &[],
                &shown,
            )
            .unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        let [male, female] = [&names[0], &names[1]].map(|n| {
            report
                .bodies
                .iter()
                .find(|body| &body.name == n)
                .unwrap()
                .shape
                .clone()
                .unwrap()
        });
        // Two pegs added to the first, two holes cut from the second.
        assert!(
            occt::volume(&male) > before[0] + 2.0 * 80.0
                && occt::volume(&female) < before[1] - 2.0 * 80.0
        );
        (male, female)
    };
    let overlap = |male: &occt::Shape, female: &occt::Shape| {
        let mut other = occt::shapes_new();
        occt::shapes_push(other.pin_mut(), female);
        occt::combine(2, male, &other, 0.0)
            .map(|shape| occt::volume(&shape))
            .unwrap_or(0.0)
    };
    let snug = scad::calibration::fit("snug").unwrap();
    let (male, female) = joined("snug");
    assert!(overlap(&male, &female) < 1e-3);
    // Shifted across the pegs: nothing binds until past half the clearance.
    let shifted = |by: f64| {
        occt::transform_shape(&male, &occt::trsf_translation(&[0.0, by, 0.0]), true).unwrap()
    };
    assert!(overlap(&shifted(snug / 2.0 - 0.02), &female) < 1e-3);
    assert!(overlap(&shifted(snug / 2.0 + 0.05), &female) > 1e-3);
    // A press fit's hole is a little smaller than the 5 mm peg: a thin ring on each, along its straight part (6 mm,
    // less the 0.4 mm chamfer and the hole's 0.4 mm mouth).
    let press = scad::calibration::fit("press").unwrap();
    assert!(press < 0.0);
    let (male, female) = joined("press");
    let rings = 2.0 * std::f64::consts::PI * 5.0 * (-press / 2.0) * (6.0 - 0.4 - 0.4);
    let found = overlap(&male, &female);
    assert!(
        found > 0.8 * rings && found < 1.2 * rings,
        "{found} against {rings}"
    );
}

/// Screws through the first block (20 thick behind the shared face) into self-tapping pilot holes in the second: the
/// holes are the sizes the screw needs, and a screw that can't do its job is refused with the numbers.
#[test]
fn screws_go_through_the_first_part_into_pilot_holes() {
    let join = |first_thick: f64, extra: Value| {
        let mut inputs = json!({ "style": "screw", "male": "a", "size": "medium", "retention": "standard",
            "material": "petg", "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3",
            "min_wall": "0.8", "lead_in": "0.4", "count": 2, "spacing": "80", "edge_offset": "1", "seat": false,
            "screw": "M3", "screw_length": "25", "counterbore": true });
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let (mut model, shown, names) = two_boxes(
            json!({ "width": format!("{first_thick} mm"), "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let before = [occt::volume(&a), occt::volume(&b)];
        let pair = contact_faces(&a, &b).unwrap()[0];
        let report = model.add_clip_joint(
            (&names[0], pair.a),
            (&names[1], pair.b),
            inputs,
            &[],
            &shown,
        )?;
        let removed: Vec<f64> = names
            .iter()
            .zip(before)
            .map(|(n, was)| {
                let body = report.bodies.iter().find(|body| &body.name == n).unwrap();
                was - occt::volume(body.shape.as_ref().unwrap())
            })
            .collect();
        let message = model.steps().pop().unwrap().message.unwrap_or_default();
        Ok::<_, String>((removed, message))
    };
    let circle = |diameter: f64| std::f64::consts::PI * diameter * diameter / 4.0;
    // M3: a 3.4 mm clearance hole through 20 mm, with a 6 × 3 mm recess for the head on the far side; the 25 mm screw
    // reaches 25 − 17 = 8 mm into the second part, whose 2.5 mm pilot is 1 mm deeper.
    let (removed, message) = join(20.0, json!({})).unwrap();
    assert_eq!(message, "Joined with 2 M3 × 25 screws.");
    let through = 2.0 * (circle(3.4) * 20.0 + (circle(6.0) - circle(3.4)) * 3.0);
    let pilot = 2.0 * circle(2.5) * 9.0;
    assert!(
        (removed[0] - through).abs() < 0.5,
        "{removed:?} against {through}"
    );
    assert!(
        (removed[1] - pilot).abs() < 0.5,
        "{removed:?} against {pilot}"
    );
    // Without the recess the screw reaches only 25 − 20 = 5 mm: still enough for an M3.
    let (removed, _) = join(20.0, json!({ "counterbore": false })).unwrap();
    assert!(
        (removed[0] - 2.0 * circle(3.4) * 20.0).abs() < 0.5,
        "{removed:?}"
    );
    assert!(
        (removed[1] - 2.0 * circle(2.5) * 6.0).abs() < 0.5,
        "{removed:?}"
    );
    // Left at 0, the shortest standard screw that holds: through 17 mm it needs 4.5 more, so 25.
    let (removed, message) = join(20.0, json!({ "screw_length": "0" })).unwrap();
    assert_eq!(message, "Joined with 2 M3 × 25 screws.");
    assert!((removed[1] - pilot).abs() < 0.5, "{removed:?}");
    // Too short to hold in the second part, or a head recess deeper than the first part allows.
    let error = join(20.0, json!({ "screw_length": "20" })).unwrap_err();
    assert!(
        error.contains("reaches only") && error.contains("longer screw"),
        "{error}"
    );
    let error = join(3.5, json!({})).unwrap_err();
    assert!(
        error.contains("too thin") && error.contains("recess"),
        "{error}"
    );
}

/// Left on automatic, one screw length serves the whole joint: it holds under the thickest spot, and the pilot under
/// each screw is drilled for that same screw, so History can name one length to buy.
#[test]
fn one_automatic_screw_length_serves_every_screw() {
    let (mut model, mut shown, names) = two_boxes(
        json!({ "width": "30 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
        json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
    );
    // A second block, used to cut 18 mm off the far side of one half of the first: 30 mm under one screw, 12 under the other.
    let (cutter, block) = scad::rebuild::create_primitive(
        &mut model,
        "box",
        json!({ "width": "18 mm", "depth": "30 mm", "height": "30 mm", "x": "52 mm" }),
    )
    .unwrap();
    let id = model.payload["bodies"].as_array().unwrap().last().unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    shown.insert(id, Rc::new(block));
    let report = model
        .add_body_operation(
            "boolean",
            &names[0],
            json!({ "operation": "cut", "tools": [cutter], "keep_tool": false }),
            &[],
            &shown,
        )
        .unwrap();
    for body in &report.bodies {
        shown.insert(body.id.clone(), body.shape.clone().unwrap());
    }
    let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
    let before = occt::volume(&b);
    let pair = contact_faces(&a, &b).unwrap()[0];
    let inputs = json!({ "style": "screw", "male": "a", "min_wall": "0.8", "count": 2, "spacing": "80",
        "edge_offset": "1", "seat": false, "screw": "M3", "screw_length": "0", "counterbore": false });
    let report = model
        .add_clip_joint(
            (&names[0], pair.a),
            (&names[1], pair.b),
            inputs,
            &[],
            &shown,
        )
        .unwrap();
    let message = model.steps().pop().unwrap().message.unwrap_or_default();
    // Under 30 mm the shortest M3 reaching 4.5 mm further is 35; the 12 mm side takes that screw too.
    assert_eq!(message, "Joined with 2 M3 × 35 screws.");
    let body = report
        .bodies
        .iter()
        .find(|body| body.name == names[1])
        .unwrap();
    let removed = before - occt::volume(body.shape.as_ref().unwrap());
    let pilots =
        std::f64::consts::PI * 2.5 * 2.5 / 4.0 * ((35.0 - 30.0 + 1.0) + (35.0 - 12.0 + 1.0));
    assert!((removed - pilots).abs() < 0.5, "{removed} against {pilots}");
}

/// Hook & slot: the hooked part goes onto the other a slide's length to one side, then slides home the way History
/// says. Nothing collides on the way, and once home it can't be pulled straight off.
#[test]
fn hooks_drop_in_slide_home_and_then_hold() {
    for (size, male, lift, travel) in [
        ("small", "a", 4.3, 1.65),
        ("medium", "a", 5.3, 2.15),
        ("medium", "b", 5.3, 2.15),
        ("large", "a", 7.3, 3.15),
    ] {
        let (mut model, shown, names) = two_boxes(
            json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let before = [occt::volume(&a), occt::volume(&b)];
        let pair = contact_faces(&a, &b).unwrap()[0];
        let inputs = json!({ "style": "hook", "male": male, "size": size, "retention": "standard", "material": "petg",
            "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3", "min_wall": "0.8",
            "lead_in": "0.4", "count": 2, "spacing": "80", "edge_offset": "1", "seat": false });
        let report = model
            .add_clip_joint(
                (&names[0], pair.a),
                (&names[1], pair.b),
                inputs,
                &[],
                &shown,
            )
            .unwrap_or_else(|error| panic!("{size}: {error}"));
        // The hooked part is the one `male` names; it comes away from the other along +X (the first part) or -X.
        let (first, second, away) = if male == "a" {
            (0, 1, 1.0)
        } else {
            (1, 0, -1.0)
        };
        let [hooked, slotted] = [&names[first], &names[second]].map(|n| {
            report
                .bodies
                .iter()
                .find(|body| &body.name == n)
                .unwrap()
                .shape
                .clone()
                .unwrap()
        });
        assert!(occt::volume(&hooked) > before[first] + 1.0, "{size}");
        assert!(occt::volume(&slotted) < before[second] - 1.0, "{size}");
        let message = model.steps().pop().unwrap().message.unwrap_or_default();
        let told = format!(
            "Joined with 2 hooks. To fit them, set {} on {} {travel:.1} mm toward ",
            names[first], names[second]
        );
        let (back, way) = message
            .strip_prefix(&told)
            .and_then(|rest| {
                rest.trim_end_matches('.')
                    .split_once(", then slide it toward ")
            })
            .unwrap_or_else(|| panic!("{size}: {message}"));
        // Set off the opposite way from the one it slides home.
        assert_eq!(
            back.replace('-', "~").replace('+', "-").replace('~', "+"),
            way,
            "{message}"
        );
        let mut slide = [0.0; 3];
        let axis = ["X", "Y", "Z"]
            .iter()
            .position(|axis| way.ends_with(axis))
            .unwrap();
        slide[axis] = if way.starts_with('+') { 1.0 } else { -1.0 };
        // How much the two share with the hooked part moved `along` the slide and `off` the face (+X here).
        let overlap = |along: f64, off: f64| {
            let by = [
                slide[0] * along + away * off,
                slide[1] * along,
                slide[2] * along,
            ];
            let moved = occt::transform_shape(&hooked, &occt::trsf_translation(&by), true).unwrap();
            let mut other = occt::shapes_new();
            occt::shapes_push(other.pin_mut(), &slotted);
            occt::combine(2, &moved, &other, 0.0)
                .map(|shape| occt::volume(&shape))
                .unwrap_or(0.0)
        };
        // Dropping on, a slide's length to one side.
        for step in 0..=8 {
            let off = lift * f64::from(8 - step) / 8.0;
            let shared = overlap(-travel, off);
            assert!(
                shared < 0.01,
                "{size}: {shared} mm³ while dropping on, {off} mm out"
            );
        }
        // Sliding home.
        for step in 0..=8 {
            let along = -travel * f64::from(8 - step) / 8.0;
            let shared = overlap(along, 0.0);
            assert!(
                shared < 0.01,
                "{size}: {shared} mm³ while sliding, {along} mm short"
            );
        }
        // Home, a straight pull catches the hooks under their lips.
        let caught = overlap(0.0, 1.0);
        assert!(caught > 1.0, "{size}: only {caught} mm³ holds it");
    }
}

/// The volume two shapes share.
fn shared(first: &occt::Shape, second: &occt::Shape) -> f64 {
    let mut other = occt::shapes_new();
    occt::shapes_push(other.pin_mut(), second);
    occt::combine(2, first, &other, 0.0)
        .map(|shape| occt::volume(&shape))
        .unwrap_or(0.0)
}

/// How far `moving` can go each way across the joined face (±Y, ±Z) before it first meets `still`, to 0.001 mm.
fn play(moving: &occt::Shape, still: &occt::Shape) -> [f64; 4] {
    [[1.0, 0.0], [-1.0, 0.0], [0.0, 1.0], [0.0, -1.0]].map(|[y, z]| {
        let meets = |by: f64| {
            let to = occt::trsf_translation(&[0.0, y * by, z * by]);
            let moved = occt::transform_shape(moving, &to, true).unwrap();
            shared(&moved, still) > 1e-3
        };
        let (mut free, mut met) = (0.0, 5.0);
        while met - free > 0.001 {
            let middle = (free + met) / 2.0;
            if meets(middle) {
                met = middle;
            } else {
                free = middle;
            }
        }
        met
    })
}

/// Every joint with a clearance can move half of it each way across the joined face before anything touches, no
/// more and no less, and nothing overlaps at rest. Rails are measured without their detent, whose dimple is made
/// closer on purpose to hold the slide where it stops.
#[test]
fn every_fitted_joint_can_move_half_its_clearance_and_no_more() {
    let base = json!({ "male": "a", "size": "medium", "retention": "standard", "material": "petg",
        "clearance": "0.15", "clearance_preset": "snug", "depth_clearance": "0.3", "min_wall": "0.8",
        "lead_in": "0.4", "count": 2, "spacing": "80", "edge_offset": "1", "seat": false });
    let rails = json!({ "rails": 2, "insertion": "", "female_mode": "auto", "stop": true, "detent": false,
        "rail_width": "8", "rail_height": "3", "rail_angle": "15", "rail_length": "0" });
    let sliding = |style: &str| json!({ "style": style, "clearance_preset": "sliding", "clearance": "0.3", "slide": rails });
    let mut wrong = Vec::new();
    for (name, extra, clearance) in [
        ("Snap tab", json!({ "style": "snap_tab" }), 0.15),
        ("Tab & slot", json!({ "style": "tab_slot" }), 0.15),
        ("Printed connector", json!({ "style": "connector" }), 0.15),
        ("Hook & slot", json!({ "style": "hook" }), 0.15),
        ("Dovetail", sliding("dovetail"), 0.3),
        ("T-rail", sliding("t_rail"), 0.3),
        ("Tongue & groove", sliding("tongue_groove"), 0.3),
    ] {
        let mut inputs = base.clone();
        for (key, value) in extra.as_object().unwrap() {
            inputs[key] = value.clone();
        }
        let (mut model, shown, names) = two_boxes(
            json!({ "width": "20 mm", "depth": "60 mm", "height": "30 mm", "x": "40 mm" }),
            json!({ "width": "40 mm", "depth": "60 mm", "height": "30 mm" }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let pair = contact_faces(&a, &b).unwrap()[0];
        let report = model
            .add_clip_joint(
                (&names[0], pair.a),
                (&names[1], pair.b),
                inputs,
                &[],
                &shown,
            )
            .unwrap_or_else(|error| panic!("{name}: {error}"));
        let part = |n: &str| {
            let body = report.bodies.iter().find(|body| body.name == n).unwrap();
            body.shape.clone().unwrap()
        };
        let [first, second] = [part(&names[0]), part(&names[1])];
        // A printed connector is its own body, with a socket in each part; the others are one part against the other.
        let clips: Vec<_> = report
            .bodies
            .iter()
            .filter(|body| !names.contains(&body.name))
            .map(|body| body.shape.clone().unwrap())
            .collect();
        let pairs: Vec<(&occt::Shape, &occt::Shape)> = if name == "Printed connector" {
            assert_eq!(clips.len(), 2, "{name}");
            clips
                .iter()
                .flat_map(|clip| [(&***clip, &**first), (&***clip, &**second)])
                .collect()
        } else {
            vec![(&**first, &**second)]
        };
        for (moving, still) in pairs {
            let overlap = shared(moving, still);
            assert!(overlap < 0.01, "{name}: {overlap} mm³ overlap at rest");
            let ways = play(moving, still);
            let least = ways.into_iter().fold(f64::INFINITY, f64::min);
            if (least - clearance / 2.0).abs() > 0.006 {
                wrong.push(format!(
                    "{name}: {ways:?}, not {} at its closest",
                    clearance / 2.0
                ));
            }
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
}

/// Each hinge made through Connect changes both parts, nothing overlaps as built, and what turns has half the
/// clearance around it: the loose pin in both bores, or the lid's knuckles around the box's own pin. The lid sits on
/// the box, so it can't move down.
#[test]
fn hinges_made_through_connect_turn_with_their_clearance() {
    let sliding = scad::calibration::fit("sliding").unwrap();
    for kind in ["pin", "knuckle", "snap", "living"] {
        let (mut model, shown, names) = two_boxes(
            json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
            // A living hinge's parts stand apart, or they'd print as one solid.
            json!({ "width": "40 mm", "depth": "30 mm", "height": "4 mm", "z": if kind == "living" { "20.5 mm" } else { "20 mm" } }),
        );
        let [a, b] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
        let before = [occt::volume(&a), occt::volume(&b)];
        let count = occt::edge_fingerprints(&a).unwrap().len() as u32;
        // The box's top back edge.
        let edge = (0..count)
            .find(|&index| {
                let edge = occt::hinge_edge(&a, index).unwrap();
                [edge.start, edge.end]
                    .iter()
                    .all(|end| (end[1] - 30.0).abs() < 1e-6 && (end[2] - 20.0).abs() < 1e-6)
            })
            .unwrap();
        let report = model
            .add_hinge(
                &names[0],
                edge,
                &names[1],
                json!({ "type": kind, "clearance": "sliding", "stop": false, "flip": false }),
                &[],
                &shown,
            )
            .unwrap_or_else(|error| panic!("{kind}: {error}"));
        assert!(report.failures.is_empty(), "{kind}: {:?}", report.failures);
        let part = |n: &str| {
            let body = report.bodies.iter().find(|body| body.name == n);
            body.and_then(|body| body.shape.clone())
        };
        let lower = part(&names[0]).unwrap();
        if kind == "living" {
            // One print: the lid is joined on by the strip.
            assert!(part(&names[1]).is_none());
            assert!((occt::volume(&lower) - before[0] - before[1]).abs() > 1.0);
            continue;
        }
        let lid = part(&names[1]).unwrap();
        for (shape, was) in [(&lower, before[0]), (&lid, before[1])] {
            assert!((occt::volume(shape) - was).abs() > 1.0, "{kind}");
        }
        assert!(shared(&lower, &lid) < 0.01, "{kind}: the halves overlap");
        let close = |ways: &[f64]| {
            let least = ways.iter().copied().fold(f64::INFINITY, f64::min);
            assert!((least - sliding / 2.0).abs() < 0.006, "{kind}: {ways:?}");
        };
        if kind == "pin" {
            let pin = part("Hinge pin").unwrap();
            for half in [&lower, &lid] {
                assert!(shared(&pin, half) < 0.01, "{kind}: the pin overlaps");
                close(&play(&pin, half));
            }
        } else {
            // Not -Z: that way the lid is stopped by the box it rests on.
            close(&play(&lid, &lower)[..3]);
        }
    }
}

/// A threaded pair made through Connect: both parts are threaded and mesh as built; turning the rod while moving it a
/// pitch per turn keeps them apart, while moving it along without turning runs the threads into each other.
#[test]
fn a_threaded_pair_made_through_connect_screws_together() {
    let (mut model, mut shown, mut names) = (Model::empty(), HashMap::new(), Vec::new());
    for (kind, inputs) in [
        ("cylinder", json!({ "radius": "5 mm", "height": "20 mm" })),
        (
            "tube",
            json!({ "outer_radius": "10 mm", "inner_radius": "5 mm", "height": "20 mm" }),
        ),
    ] {
        let (name, shape) = scad::rebuild::create_primitive(&mut model, kind, inputs).unwrap();
        let id = model.payload["bodies"].as_array().unwrap().last().unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let shape: scad::rebuild::Shape = Rc::new(shape);
        shown.insert(id, shape);
        names.push(name);
    }
    let [rod, nut] = [&names[0], &names[1]].map(|n| shown_by_name(&model, &shown, n));
    let round = |shape: &occt::Shape, internal: bool| {
        (0..occt::faces(shape).unwrap().len() as u32)
            .find(|&i| {
                let data = occt::cylinder_data(&occt::sub_face(shape, i).unwrap()).unwrap();
                data.cylindrical && data.internal == internal && (data.radius - 5.0).abs() < 1e-6
            })
            .unwrap()
    };
    let before = [occt::volume(&rod), occt::volume(&nut)];
    let report = model
        .add_threaded_connection(
            (&names[0], round(&rod, false)),
            (&names[1], round(&nut, true)),
            json!({ "designation": "", "clearance": "normal", "form": "printed", "length": "0" }),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let [bolt, nut] = [&names[0], &names[1]].map(|n| {
        let body = report.bodies.iter().find(|body| &body.name == n).unwrap();
        body.shape.clone().unwrap()
    });
    assert!((occt::volume(&bolt) - before[0]).abs() > 10.0);
    assert!((occt::volume(&nut) - before[1]).abs() > 10.0);
    // The closest printed size for a 10 mm joint is P10, 2.5 mm a turn (data/threads/printed.json). The rod is turned
    // by `turn` degrees and moved `along` its axis.
    let message = model.steps().pop().unwrap().message;
    assert_eq!(message.as_deref(), Some("P10 threaded pair"));
    let pitch = 2.5;
    let meeting = |turn: f64, along: f64| {
        let turned =
            occt::trsf_rotation(&[0.0, 0.0, 0.0], &[0.0, 0.0, 1.0], turn.to_radians()).unwrap();
        let turned = occt::transform_shape(&bolt, &turned, true).unwrap();
        let moved =
            occt::transform_shape(&turned, &occt::trsf_translation(&[0.0, 0.0, along]), true)
                .unwrap();
        shared(&moved, &nut)
    };
    // As built they're already meshed.
    let rest = meeting(0.0, 0.0);
    assert!(rest < 0.05, "overlap as built: {rest} mm³");
    // Right-hand threads: a turn anticlockwise (about +Z) moves a thread +Z.
    for turn in [180.0, 360.0] {
        let shared = meeting(turn, pitch * turn / 360.0);
        assert!(shared < 0.05, "screwed {turn}°: {shared} mm³");
    }
    assert!(
        meeting(0.0, pitch / 2.0) > 1.0,
        "the threads don't hold it along the axis"
    );
}

/// A shoulder goes against the hole's mouth and a plain shaft to a blind hole's floor, whichever part moves and however
/// the two are turned, without the parts running into each other.
#[test]
fn a_shaft_is_put_in_its_hole_up_to_its_shoulder() {
    let cut = |shape: &occt::Shape, tool: &occt::Shape| {
        let mut tools = occt::shapes_new();
        occt::shapes_push(tools.pin_mut(), tool);
        occt::combine(1, shape, &tools, 0.0).unwrap()
    };
    let rod = |z: f64, radius: f64, height: f64| {
        occt::make_cylinder_on(&[20.0, 20.0, z], &[0.0, 0.0, 1.0], radius, height).unwrap()
    };
    let plate = occt::make_box(40.0, 40.0, 10.0).unwrap();
    let through = cut(&plate, &rod(-1.0, 5.1, 12.0));
    let blind = cut(&plate, &rod(4.0, 5.1, 7.0));
    let headed = occt::fuse(&rod(0.0, 5.0, 25.0), &rod(25.0, 9.0, 4.0)).unwrap();
    let boss = occt::fuse(&plate, &rod(10.0, 5.0, 8.0)).unwrap();
    let plain = rod(0.0, 5.0, 20.0);
    let over =
        occt::trsf_displacement(&[70.0, 5.0, 30.0], &[0.0, 0.6, -0.8], &[1.0, 0.0, 0.0]).unwrap();
    for (what, moving, target) in [
        ("a bolt through a plate", &headed, &through),
        ("a boss up through a plate", &boss, &through),
        ("a plate over a boss", &through, &boss),
        ("a rod in a blind hole", &plain, &blind),
        ("a bolt longer than its hole", &headed, &blind),
    ] {
        for turned in [false, true] {
            let moving = if turned {
                occt::transform_shape(moving, &over, true).unwrap()
            } else {
                moved(moving, [70.0, 0.0, 3.0])
            };
            let fit = round_fits(&moving, target).unwrap()[0];
            let (mut model, _, names) = two_boxes(json!({}), json!({}));
            let picked = |name: usize, shape, index| scad::align::PickedFace {
                name: &names[name],
                shape,
                index,
            };
            let (placed, _) = scad::align::place(
                &mut model,
                picked(0, &moving, fit.moving),
                picked(1, target, fit.target),
                json!({ "operation": "concentric", "flip": fit.flip, "offset": fit.offset }),
            )
            .unwrap();
            assert!(
                occt::common_volume(&placed, target).unwrap() < 1e-3,
                "{what} runs into it"
            );
            assert!(
                !threaded_faces(&placed, target).unwrap().is_empty(),
                "{what} isn't in it"
            );
            assert!(
                !contact_faces(&placed, target).unwrap().is_empty(),
                "{what} doesn't seat"
            );
        }
    }
    assert!(round_fits(&plate, &through).unwrap().is_empty());
}
