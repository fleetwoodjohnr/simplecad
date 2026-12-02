//! Measure (brief §15): readings come from the exact geometry, checked here against shapes of known dimensions.

use occt::Shape;
use scad::measure::{Pick, Reading, measure};

fn value(readings: &[Reading], label: &str) -> Option<f64> {
    readings
        .iter()
        .find(|reading| reading.label == label)
        .map(|reading| reading.values[0])
}
fn has(readings: &[Reading], label: &str) -> bool {
    readings.iter().any(|reading| reading.label == label)
}
fn near(a: Option<f64>, b: f64) -> bool {
    a.is_some_and(|a| (a - b).abs() < 1e-7)
}
fn labels(readings: &[Reading]) -> Vec<&'static str> {
    readings.iter().map(|reading| reading.label).collect()
}

/// The face of `shape` that is `geometry`, the `nth` of them.
fn face_of(shape: &Shape, geometry: &str, nth: usize) -> u32 {
    (0..occt::faces(shape).unwrap().len() as u32)
        .filter(|&i| occt::face_fingerprint(shape, i).unwrap().geometry == geometry)
        .nth(nth)
        .unwrap()
}
/// The planar face whose outward normal is `normal` and whose centre is on `along` at `at`.
fn plane_face(shape: &Shape, normal: [f64; 3], axis: usize, at: f64) -> u32 {
    occt::faces(shape)
        .unwrap()
        .iter()
        .position(|face| {
            face.planar
                && face
                    .normal
                    .iter()
                    .zip(normal)
                    .all(|(a, b)| (a - b).abs() < 1e-9)
                && (face.center[axis] - at).abs() < 1e-9
        })
        .unwrap() as u32
}
/// The straight edge of `shape` from `a` to `b` (either way round).
fn edge_between(shape: &Shape, a: [f64; 3], b: [f64; 3]) -> u32 {
    let same = |p: [f64; 3], q: [f64; 3]| p.iter().zip(q).all(|(p, q)| (p - q).abs() < 1e-9);
    (0..occt::edge_fingerprints(shape).unwrap().len() as u32)
        .find(|&i| {
            let edge = occt::hinge_edge(shape, i).unwrap();
            edge.straight
                && ((same(edge.start, a) && same(edge.end, b))
                    || (same(edge.start, b) && same(edge.end, a)))
        })
        .unwrap()
}

#[test]
fn the_readings_of_one_box_are_its_known_dimensions() {
    // What Measure gave before this item, kept as it was.
    let shape = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let body = measure(&[(&shape, Pick::Body)]).unwrap();
    assert!(near(value(&body, "Volume"), 24_000.0));
    assert!(near(value(&body, "Surface area"), 5_200.0));
    // OCCT's bounds are widened by the shape's tolerance (2e-7 here): invisible at three decimals, so within 1e-6.
    let bounds = &body
        .iter()
        .find(|r| r.label == "Bounding box")
        .unwrap()
        .values;
    assert!(
        bounds
            .iter()
            .zip([40.0, 30.0, 20.0])
            .all(|(a, b)| (a - b).abs() < 1e-6),
        "{bounds:?}"
    );
    let top = plane_face(&shape, [0.0, 0.0, 1.0], 2, 20.0);
    assert!(near(
        value(&measure(&[(&shape, Pick::Face(top))]).unwrap(), "Area"),
        1_200.0
    ));
    let edge = edge_between(&shape, [0.0, 0.0, 0.0], [40.0, 0.0, 0.0]);
    assert!(near(
        value(&measure(&[(&shape, Pick::Edge(edge))]).unwrap(), "Length"),
        40.0
    ));
}

#[test]
fn two_holes_or_shafts_are_measured_axis_to_axis_whatever_their_depth() {
    // Axes along Z through (0, 0) and (30, 40), one 10 long from z = 0, the other 20 long from z = 3: 50 apart. Their
    // middles are 8 apart in height too, so the centre-to-centre reading is not the hole spacing.
    let a = occt::make_cylinder_on(&[0.0, 0.0, 0.0], &[0.0, 0.0, 1.0], 5.0, 10.0).unwrap();
    let b = occt::make_cylinder_on(&[30.0, 40.0, 3.0], &[0.0, 0.0, 1.0], 3.0, 20.0).unwrap();
    let readings = measure(&[
        (&a, Pick::Face(face_of(&a, "cylinder", 0))),
        (&b, Pick::Face(face_of(&b, "cylinder", 0))),
    ])
    .unwrap();
    assert!(
        near(value(&readings, "Axis distance"), 50.0),
        "{:?}",
        labels(&readings)
    );
    assert!(near(
        value(&readings, "Centre distance"),
        (50.0f64.powi(2) + 8.0f64.powi(2)).sqrt()
    ));
    // Parallel: there is no angle to give.
    assert!(!has(&readings, "Axis angle"));
}

#[test]
fn skew_axes_have_their_shortest_distance_and_their_angle() {
    // Z through the origin, and X through (0, 7, 10): the lines pass 7 apart (their gap in Y), a right angle between them.
    let a = occt::make_cylinder_on(&[0.0, 0.0, 0.0], &[0.0, 0.0, 1.0], 2.0, 20.0).unwrap();
    let b = occt::make_cylinder_on(&[-10.0, 7.0, 10.0], &[1.0, 0.0, 0.0], 2.0, 20.0).unwrap();
    let readings = measure(&[
        (&a, Pick::Face(face_of(&a, "cylinder", 0))),
        (&b, Pick::Face(face_of(&b, "cylinder", 0))),
    ])
    .unwrap();
    assert!(near(value(&readings, "Axis distance"), 7.0));
    assert!(near(value(&readings, "Axis angle"), 90.0));
    // Axes 30° apart: X and a line turned 30° about Z.
    let c = occt::make_cylinder_on(&[0.0, 0.0, 0.0], &[1.0, 0.0, 0.0], 2.0, 20.0).unwrap();
    let d = occt::make_cylinder_on(
        &[0.0, 0.0, 5.0],
        &[30f64.to_radians().cos(), 30f64.to_radians().sin(), 0.0],
        2.0,
        20.0,
    )
    .unwrap();
    let readings = measure(&[
        (&c, Pick::Face(face_of(&c, "cylinder", 0))),
        (&d, Pick::Face(face_of(&d, "cylinder", 0))),
    ])
    .unwrap();
    assert!(near(value(&readings, "Axis angle"), 30.0));
    assert!(near(value(&readings, "Axis distance"), 5.0));
}

#[test]
fn parallel_faces_have_the_distance_between_their_planes_even_where_they_do_not_overlap() {
    // The top of a 40 × 30 × 20 box, and the underside of a 10-cube whose bottom is at z = 5 and which starts 20 past the
    // box's end: the planes are 15 apart; the nearest the faces come to each other, 25 (20 across and 15 up).
    let box_a = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let cube = occt::move_shape(
        &occt::make_box(10.0, 10.0, 10.0).unwrap(),
        &[
            60.0, 0.0, 5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0,
        ],
    )
    .unwrap();
    let top = plane_face(&box_a, [0.0, 0.0, 1.0], 2, 20.0);
    let under = plane_face(&cube, [0.0, 0.0, -1.0], 2, 5.0);
    let readings = measure(&[(&box_a, Pick::Face(top)), (&cube, Pick::Face(under))]).unwrap();
    assert!(
        near(value(&readings, "Distance between planes"), 15.0),
        "{:?}",
        labels(&readings)
    );
    assert!(near(value(&readings, "Minimum distance"), 25.0));
    // Facing the same way, or at an angle: no such distance, and the angle is as before.
    let side = plane_face(&box_a, [1.0, 0.0, 0.0], 0, 40.0);
    let readings = measure(&[(&box_a, Pick::Face(top)), (&box_a, Pick::Face(side))]).unwrap();
    assert!(!has(&readings, "Distance between planes"));
    assert!(near(value(&readings, "Angle"), 90.0));
}

#[test]
fn two_straight_edges_have_the_angle_between_them() {
    let shape = occt::make_box(40.0, 30.0, 20.0).unwrap();
    // Meeting at a corner: the angle between them there.
    let along_x = edge_between(&shape, [0.0, 0.0, 0.0], [40.0, 0.0, 0.0]);
    let along_y = edge_between(&shape, [0.0, 0.0, 0.0], [0.0, 30.0, 0.0]);
    let readings =
        measure(&[(&shape, Pick::Edge(along_x)), (&shape, Pick::Edge(along_y))]).unwrap();
    assert!(
        near(value(&readings, "Angle"), 90.0),
        "{:?}",
        labels(&readings)
    );
    // Not meeting (X along the bottom, Y along the top): the angle between the lines.
    let top_y = edge_between(&shape, [0.0, 0.0, 20.0], [0.0, 30.0, 20.0]);
    let readings = measure(&[(&shape, Pick::Edge(along_x)), (&shape, Pick::Edge(top_y))]).unwrap();
    assert!(near(value(&readings, "Angle between lines"), 90.0));
    // Parallel, opposite: none apart from the distance.
    let far_x = edge_between(&shape, [0.0, 30.0, 20.0], [40.0, 30.0, 20.0]);
    let readings = measure(&[(&shape, Pick::Edge(along_x)), (&shape, Pick::Edge(far_x))]).unwrap();
    assert!(near(value(&readings, "Angle between lines"), 0.0));
    assert!(near(
        value(&readings, "Minimum distance"),
        (30.0f64.powi(2) + 20.0f64.powi(2)).sqrt()
    ));
}

#[test]
fn a_ball_has_its_radius_and_diameter() {
    let ball = occt::make_sphere(7.0).unwrap();
    let readings = measure(&[(&ball, Pick::Face(face_of(&ball, "sphere", 0)))]).unwrap();
    assert!(
        near(value(&readings, "Radius"), 7.0),
        "{:?}",
        labels(&readings)
    );
    assert!(near(value(&readings, "Diameter"), 14.0));
    assert!(near(
        value(&readings, "Area"),
        4.0 * std::f64::consts::PI * 49.0
    ));
}
