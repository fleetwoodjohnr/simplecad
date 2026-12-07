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
