// The six Shape recipes and the solids users get back from them.
use scad::{align::exact_bounds, document::Model, export, project, rebuild};
use serde_json::json;
use std::collections::HashMap;

fn make(kind: &str, inputs: serde_json::Value) -> occt::UniquePtr<occt::Shape> {
    let mut model = Model::empty();
    let (_, shape) = rebuild::create_primitive(&mut model, kind, inputs).unwrap();
    assert_eq!(occt::solid_count(&shape), 1);
    assert_eq!(occt::open_edges(&shape), 0);
    assert!(occt::is_valid(&shape).unwrap());
    assert!(occt::volume(&shape) > 0.);
    assert!(model.steps()[0].shape_settings.is_some());
    shape
}

fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 0.005, "{a} vs {b}");
}

#[test]
fn frame_clears_the_photo_and_holds_the_edges() {
    let shape = make(
        "ornate_frame",
        json!({"photo_width":"4in","photo_height":"6in"}),
    );
    let [x, y, z, right, top, front] = exact_bounds(&shape).unwrap();
    close(x, -79.8);
    close(y, -105.2);
    close(z, 0.);
    close(right, 79.8);
    close(top, 105.2);
    assert!((13.0..=15.01).contains(&front));
    // As in the viewport, mesh before measuring interference so its broad-phase box is cheap.
    occt::mesh(&shape, 0.05, 0.35).unwrap();
    let overlap = |w: f64, h: f64, z: f64, t: f64| {
        let block = occt::make_box_between(&[-w / 2., -h / 2., z], &[w / 2., h / 2., t]).unwrap();
        occt::common_volume(&shape, &block).unwrap()
    };
    close(overlap(102.1, 152.9, 0., 6.), 0.);
    close(overlap(95.6, 146.4, 0., 9.), 0.);
    close(
        overlap(101.6, 152.4, 6., 9.),
        (101.6 * 152.4 - 95.6 * 146.4) * 3.,
    );
}

#[test]
fn corner_position_rotates_the_arms_and_keeps_the_back_down() {
    for kind in ["scroll_corner", "floral_corner"] {
        for (corner, x, y) in [
            ("top_left", -1., 1.),
            ("top_right", 1., 1.),
            ("bottom_left", -1., -1.),
            ("bottom_right", 1., -1.),
        ] {
            let part = make(kind, json!({"corner":corner,"size":"45 * 2"}));
            let center = occt::volume_center(&part).unwrap();
            assert!(center[0] * x > 0. && center[1] * y > 0.);
            let b = exact_bounds(&part).unwrap();
            close(b[2], 0.);
            close(b[3] - b[0], 90.);
            close(b[4] - b[1], 90.);
        }
    }
}

#[test]
fn edit_undo_save_and_rebuild_whole_molding_repeats() {
    let mut model = Model::empty();
    let (_, part) = rebuild::create_primitive(
        &mut model,
        "ornate_molding",
        json!({"length":"24","spacing":"24"}),
    )
    .unwrap();
    let one = occt::volume(&part);
    let id = model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let step = &model.steps()[0];
    let shown = HashMap::from([(id, std::rc::Rc::new(part))]);
    let report = model
        .edit_step_settings(
            &step.id,
            [("length".into(), "72".into())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty());
    model.undo().unwrap();
    assert_eq!(
        model.steps()[0].shape_settings.as_ref().unwrap()["length"],
        "24"
    );
    model.redo().unwrap();
    let bytes = model.save(&[]).unwrap();
    let mut reopened = Model::open(&project::read(&bytes).unwrap());
    let report = rebuild::rebuild(
        &mut reopened,
        &bytes,
        &HashMap::new(),
        &[step.id.clone()].into(),
    )
    .unwrap();
    assert!(report.failures.is_empty());
    let shape = report.bodies[0].shape.as_ref().unwrap();
    close(occt::volume(shape), 3. * one);
    close(exact_bounds(shape).unwrap()[3], 36.);
}

#[test]
fn new_shapes_mesh_and_export() {
    for kind in [
        "ornate_molding",
        "scroll_corner",
        "floral_corner",
        "ornate_frame",
        "ionic_pillar",
        "ornate_pillar",
    ] {
        let now = std::time::Instant::now();
        let shape = make(kind, json!({}));
        let mesh = occt::mesh(&shape, 0.05, 0.35).unwrap();
        assert!(
            mesh.face_tri_start.windows(2).all(|p| p[1] > p[0]),
            "{kind}"
        );
        eprintln!(
            "{kind} {} triangles in {:?}",
            mesh.indices.len() / 3,
            now.elapsed()
        );
        let mut parts = occt::shapes_new();
        occt::shapes_push(parts.pin_mut(), &shape);
        let step = occt::write_step(&parts).unwrap();
        assert!(step.starts_with(b"ISO-10303-21"));
        for format in ["stl", "obj", "3mf"] {
            let part = export::Part {
                name: kind,
                positions: &mesh.positions,
                indices: &mesh.indices,
                color: None,
                opacity: None,
            };
            assert!(!export::encode(format, &[part]).unwrap().is_empty());
        }
    }
}

#[test]
fn pillars_keep_their_foot_and_total_height() {
    for (kind, width) in [("ionic_pillar", 32.), ("ornate_pillar", 46.)] {
        let part = make(
            kind,
            json!({"height":"100","base_width":"32","flutes":"12"}),
        );
        let [_, low, z, _, high, top] = exact_bounds(&part).unwrap();
        close(z, 0.);
        close(top, 100.);
        close(high - low, width);
    }
}

#[test]
fn reject_impossible_dimensions_before_building() {
    for (kind, inputs) in [
        ("ornate_frame", json!({"recess":"10"})),
        ("scroll_corner", json!({"corner":"sideways"})),
        ("ornate_molding", json!({"length":"2000","spacing":"6"})),
        ("ionic_pillar", json!({"flutes":"11.5"})),
        ("ornate_pillar", json!({"foot_diameter":"12"})),
    ] {
        assert!(rebuild::create_primitive(&mut Model::empty(), kind, inputs).is_err());
    }
}
