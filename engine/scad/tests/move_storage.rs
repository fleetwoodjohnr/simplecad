//! A move is saved as its geometry at a new place, not as another copy of it.

use scad::document::Model;
use serde_json::json;
use std::collections::HashMap;
use std::rc::Rc;

#[test]
fn moving_a_body_again_adds_no_geometry_and_saves_it_where_it_stands() {
    let shape = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let mut model = Model::new_box(occt::write_brep(&shape).unwrap()).unwrap();
    let mut shown: occt::UniquePtr<occt::Shape> = shape;
    let mut blobs = Vec::new();
    for dx in 1..=5 {
        shown = scad::rebuild::create_transform(
            &mut model,
            "Box",
            &shown,
            "Move",
            json!({ "dx": dx.to_string(), "dy": "0", "dz": "0" }),
        )
        .unwrap();
        blobs.push(model.blobs.len());
    }
    // The first move of this geometry may write it; the rest only place it.
    assert_eq!(blobs[1..], [blobs[0]; 4], "{blobs:?}");

    let saved = model.save(&[]).unwrap();
    let open = |bytes: &[u8]| {
        let project = scad::project::read(bytes).unwrap();
        let body = &project.bodies[0];
        let mut shape = occt::read_brep(body.brep.as_ref().unwrap()).unwrap();
        if let Some(matrix) = &body.location {
            shape = occt::located(&shape, matrix).unwrap();
        }
        (project, occt::bounds(&shape).unwrap())
    };
    let (project, bounds) = open(&saved);
    // 1+2+3+4+5 mm along X.
    assert!(
        (bounds[0] - 15.0).abs() < 1e-6 && (bounds[3] - 55.0).abs() < 1e-6,
        "{bounds:?}"
    );

    // Every step undone from the saved file, each rebuilt where it stood.
    let mut reopened = Model::open(&project);
    let mut current: HashMap<String, Rc<occt::UniquePtr<occt::Shape>>> = HashMap::new();
    for expected in [10.0, 6.0, 3.0, 1.0, 0.0] {
        let stale = reopened.move_history(false).unwrap();
        let report = scad::rebuild::rebuild(&mut reopened, &saved, &current, &stale).unwrap();
        assert!(report.failures.is_empty(), "{:?}", report.failures);
        let body = report.bodies[0].shape.clone().unwrap();
        assert!(
            (occt::bounds(&body).unwrap()[0] - expected).abs() < 1e-6,
            "expected {expected}, got {:?}",
            occt::bounds(&body).unwrap()
        );
        current = HashMap::from([(report.bodies[0].id.clone(), body)]);
    }
}
