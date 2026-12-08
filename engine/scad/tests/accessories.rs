// The accessory rail and the slide switch's knob cap and guard: made from the Shape panel, the right size, and edited
// from History.

use scad::document::Model;
use serde_json::json;
use std::collections::HashMap;
use std::f64::consts::PI;

fn make(
    kind: &str,
    inputs: serde_json::Value,
) -> Result<(Model, String, occt::UniquePtr<occt::Shape>), String> {
    let mut model = Model::empty();
    let (name, shape) = scad::rebuild::create_primitive(&mut model, kind, inputs)?;
    Ok((model, name, shape))
}

fn close(actual: f64, expected: f64, what: &str) {
    assert!(
        (actual - expected).abs() < 1e-3 * expected.abs().max(1.0),
        "{what}: {actual} vs {expected}"
    );
}

fn bounds(shape: &occt::Shape, expected: [f64; 6]) {
    let found = occt::bounds(shape).unwrap();
    for (axis, (got, want)) in found.iter().zip(expected).enumerate() {
        assert!(
            (got - want).abs() < 1e-3,
            "bound {axis}: {got} vs {want} in {found:?}"
        );
    }
}

/// The MIL-STD-1913 profile's area, and the part of it a slot this deep takes (between the 45° top faces and the side
/// flats, as the defaults have it).
fn rail_areas(width: f64, top: f64, edge: f64, height: f64, slot_depth: f64) -> (f64, f64) {
    let (w, t) = (width / 2.0, top / 2.0);
    let bevel = w - t;
    let head = (t + w) * bevel * 2.0 + 2.0 * w * (edge - bevel);
    let neck = 2.0 * t * (height - edge - bevel);
    assert!(slot_depth > bevel && slot_depth < edge);
    (
        head + neck,
        (t + w) * bevel + 2.0 * w * (slot_depth - bevel),
    )
}

#[test]
fn a_picatinny_rail_has_the_standard_profile_and_its_slots_every_10_01_mm() {
    let (_, name, rail) = make("accessory_rail", json!({ "length": "100 mm" })).unwrap();
    assert_eq!(name, "Rail");
    assert!(occt::is_valid(&rail).unwrap());
    bounds(&rail, [-50.0, -10.605, 0.0, 50.0, 10.605, 9.32]);
    // floor((100 − 2 × 3 − 5.23) / 10.01) + 1 = 9 slots, 5.23 wide and 3 deep.
    let (area, band) = rail_areas(21.21, 15.67, 4.17, 9.32, 3.0);
    close(
        occt::volume(&rail),
        area * 100.0 - 9.0 * band * 5.23,
        "volume with 9 slots",
    );

    // One spacing longer: one more slot.
    let (_, _, longer) = make("accessory_rail", json!({ "length": "110.01 mm" })).unwrap();
    close(
        occt::volume(&longer),
        area * 110.01 - 10.0 * band * 5.23,
        "volume with 10 slots",
    );

    // Two screw holes, 3.4 mm (M3), through the 4.78 mm flats between slots.
    let (_, _, screwed) = make(
        "accessory_rail",
        json!({ "length": "100 mm", "screw_holes": "2" }),
    )
    .unwrap();
    assert!(occt::is_valid(&screwed).unwrap());
    let hole = PI * 1.7 * 1.7 * 9.32;
    close(
        occt::volume(&screwed),
        occt::volume(&rail) - 2.0 * hole,
        "volume with two screw holes",
    );
}

#[test]
fn a_rail_that_cannot_be_made_says_why() {
    let error = |inputs| make("accessory_rail", inputs).err().unwrap();
    assert!(error(json!({ "slot_width": "10 mm" })).contains("does not fit"));
    assert!(error(json!({ "top_width": "25 mm" })).contains("narrower"));
    assert!(error(json!({ "height": "5 mm" })).contains("at least"));
    assert!(error(json!({ "length": "40 mm", "screw_holes": "9" })).contains("screw hole"));
    assert!(
        error(json!({ "screw_holes": "1", "screw_diameter": "4.5 mm" })).contains("does not fit")
    );
}

#[test]
fn a_knob_cap_has_a_socket_for_the_lever_and_ridges_on_top() {
    let (_, name, knob) = make("switch_knob", json!({})).unwrap();
    assert_eq!(name, "Knob cap");
    assert!(occt::is_valid(&knob).unwrap());
    bounds(&knob, [-4.5, -3.5, 0.0, 4.5, 3.5, 6.6]);
    // The 3.9 mm lever with 0.15 mm all round: a 4.2 × 4.2 × 3.5 socket; three ridges 0.8 × 7 × 0.6.
    close(
        occt::volume(&knob),
        9.0 * 7.0 * 6.0 - 4.2 * 4.2 * 3.5 + 3.0 * 0.8 * 7.0 * 0.6,
        "volume",
    );
    let tight = make("switch_knob", json!({ "width": "5 mm" }))
        .err()
        .unwrap();
    assert!(tight.contains("0.8 mm wall"), "{tight}");
}

#[test]
fn a_switch_guard_is_a_hood_open_both_ends_with_two_screw_tabs() {
    let (_, name, guard) = make("switch_guard", json!({})).unwrap();
    assert_eq!(name, "Switch guard");
    assert!(occt::is_valid(&guard).unwrap());
    bounds(&guard, [-11.6, -4.6, 0.0, 11.6, 4.6, 5.5]);
    let hood = (11.2 * 9.2 - 8.0 * 6.0) * 5.5;
    let tabs = 2.0 * 6.0 * 9.2 * 2.0 - 2.0 * PI * 1.35 * 1.35 * 2.0;
    close(occt::volume(&guard), hood + tabs, "volume");
    let (_, _, bare) = make("switch_guard", json!({ "tab_length": "0 mm" })).unwrap();
    close(occt::volume(&bare), hood, "volume without tabs");
}

#[test]
fn a_rails_spacing_is_edited_from_history() {
    let (mut model, _, rail) = make("accessory_rail", json!({ "length": "100 mm" })).unwrap();
    let id = model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let step = model.steps().into_iter().next().unwrap();
    assert!(
        step.shape_settings.is_some(),
        "History offers the rail's settings"
    );
    let shown = HashMap::from([(id, std::rc::Rc::new(rail))]);
    let report = model
        .edit_step_settings(
            &step.id,
            [("slot_spacing".to_string(), "12 mm".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let edited = report.bodies[0].shape.as_ref().unwrap();
    // floor((100 − 6 − 5.23) / 12) + 1 = 8 slots.
    let (area, band) = rail_areas(21.21, 15.67, 4.17, 9.32, 3.0);
    close(
        occt::volume(edited),
        area * 100.0 - 8.0 * band * 5.23,
        "volume with 8 slots",
    );
}

/// A switch as one solid, the way a board's STEP model has it: a 20 × 10 × 8 housing with a 3.9 × 2.5 lever standing
/// 4.6 mm out of its top, then turned 30° about a slanted axis and moved, so a frame mix-up shows. `ridged`: three V
/// ridges 0.3 mm high across the lever's end, as the UPS board's XKB switch has (so it stands 4.9 mm out).
fn turned_switch(ridged: bool) -> (occt::UniquePtr<occt::Shape>, occt::UniquePtr<occt::Trsf>) {
    let housing = occt::make_box_between(&[0.0, 0.0, 0.0], &[20.0, 10.0, 8.0]).unwrap();
    let lever = occt::make_box_between(&[8.05, 3.75, 8.0], &[11.95, 6.25, 12.6]).unwrap();
    let mut switch = occt::fuse(&housing, &lever).unwrap();
    if ridged {
        // A sawtooth 1.2 wide, 0.3 high, 2.5 long (its height along Y, its length along Z), and its mirror: a V.
        let tooth = occt::make_wedge(0.6, 0.3, 2.5, 0.0).unwrap();
        let mirrored = occt::transform_shape(
            &tooth,
            &occt::trsf_mirror(&[0.0; 3], &[1.0, 0.0, 0.0]).unwrap(),
            true,
        )
        .unwrap();
        let ridge = occt::fuse(&tooth, &mirrored).unwrap();
        // Standing up on the lever's end, running along Y.
        let up =
            occt::trsf_rotation(&[0.0; 3], &[1.0, 0.0, 0.0], std::f64::consts::FRAC_PI_2).unwrap();
        for x in [8.65, 10.0, 11.35] {
            let place = occt::trsf_multiplied(&occt::trsf_translation(&[x, 6.25, 12.6]), &up);
            switch = occt::fuse(
                &switch,
                &occt::transform_shape(&ridge, &place, true).unwrap(),
            )
            .unwrap();
        }
    }
    let s = 0.5_f64.sqrt();
    let place = occt::trsf_multiplied(
        &occt::trsf_translation(&[30.0, -12.0, 5.0]),
        &occt::trsf_rotation(&[0.0; 3], &[s, s, 0.0], 30_f64.to_radians()).unwrap(),
    );
    (occt::transform_shape(&switch, &place, true).unwrap(), place)
}

fn face_at(shape: &occt::Shape, point: Vec<f64>) -> u32 {
    (0..)
        .map_while(|index| occt::sub_face(shape, index).ok().map(|face| (index, face)))
        .find(|(_, face)| {
            let plane = occt::plane_frame(face).unwrap();
            plane.planar
                && plane
                    .center
                    .iter()
                    .zip(&point)
                    .all(|(a, b)| (a - b).abs() < 1e-6)
        })
        .map(|(index, _)| index)
        .expect("the lever's end")
}

#[test]
fn a_knob_cap_fitted_to_a_switch_goes_over_its_lever_and_touches_nothing() {
    fitted_to(false);
}

#[test]
fn a_ridged_lever_is_fitted_from_any_of_its_ridges() {
    fitted_to(true);
}

fn fitted_to(ridged: bool) {
    let (switch, place) = turned_switch(ridged);
    // A flat end, or one slope of the middle ridge (0.6 mm across it, 0.15 up: its middle).
    let end = face_at(
        &switch,
        occt::trsf_point(
            &place,
            &if ridged {
                [10.3, 5.0, 12.75]
            } else {
                [10.0, 5.0, 12.6]
            },
        ),
    );
    let tall = if ridged { 4.9 } else { 4.6 };
    // Its sides are level with each other here, so say which way it slides: along the housing's 20 mm.
    let along_x = |fit: &scad::accessories::SwitchFit| {
        let x = occt::trsf_point(&place, &[1.0, 0.0, 0.0]);
        let o = occt::trsf_point(&place, &[0.0; 3]);
        (0..3)
            .map(|i| fit.slide[i] * (x[i] - o[i]))
            .sum::<f64>()
            .abs()
            > 0.999
    };
    let fit = [false, true]
        .into_iter()
        .map(|v| scad::accessories::switch_fit(&switch, end, Some(v)).unwrap())
        .find(along_x)
        .expect("one side of the end runs along X");
    close(fit.lever[0], 3.9, "lever along the slide");
    close(fit.lever[1], 2.5, "lever across");
    close(fit.reach, tall, "reach");
    let (socket, clearance) = (3.5, 0.15);
    let at: Vec<f64> = (0..3)
        .map(|i| fit.end[i] - socket * fit.normal[i])
        .collect();
    let (_, _, cap) = make(
        "switch_knob",
        json!({ "lever_width": fit.lever[0], "lever_thickness": fit.lever[1], "socket_depth": socket,
            "clearance": clearance, "x": at[0], "y": at[1], "z": at[2] }),
    )
    .unwrap();
    let turn = occt::trsf_rotation(&at, &fit.axis, fit.angle.to_radians()).unwrap();
    let cap = occt::transform_shape(&cap, &turn, true).unwrap();
    assert!(
        occt::common_volume(&cap, &switch).unwrap() < 1e-6,
        "the cap touches the switch"
    );
    // Its outline, made solid, holds exactly the lever's top 3.5 mm: so the socket is centred on it and points along it.
    let block = occt::make_box_between(&[-4.5, -3.5, 0.0], &[4.5, 3.5, socket]).unwrap();
    let block = occt::transform_shape(&block, &occt::trsf_translation(&at), true).unwrap();
    let block = occt::transform_shape(&block, &turn, true).unwrap();
    // (Of a ridged one, its top 0.3 mm is the three ridges, 1.2 across and 2.5 long.)
    close(
        occt::common_volume(&block, &switch).unwrap(),
        if ridged {
            3.9 * 2.5 * (socket - 0.3) + 3.0 * 0.6 * 0.3 * 2.5
        } else {
            3.9 * 2.5 * socket
        },
        "lever inside the cap's outline",
    );
    // Clicking the lever's side instead: the housing reaches past it that way, so nothing could go on it.
    let side = face_at(&switch, occt::trsf_point(&place, &[11.95, 5.0, 10.3]));
    assert!(scad::accessories::switch_fit(&switch, side, None).is_err());
}
