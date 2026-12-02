//! The points parts offer for snapping (`occt::snap_data`) come from the exact geometry.

use occt::{SnapData, SnapType};

fn of(shape: &occt::Shape, kind: fn(&SnapType) -> bool) -> Vec<SnapData> {
    occt::snap_data(shape)
        .unwrap()
        .into_iter()
        .filter(|s| kind(&s.kind))
        .collect()
}
fn corners(shape: &occt::Shape) -> Vec<SnapData> {
    of(shape, |k| *k == SnapType::Corner)
}
fn midpoints(shape: &occt::Shape) -> Vec<SnapData> {
    of(shape, |k| *k == SnapType::Midpoint)
}
fn centers(shape: &occt::Shape) -> Vec<SnapData> {
    of(shape, |k| *k == SnapType::Center)
}
/// Flat faces' centres, which come with every face (`occt::faces`).
fn face_centers(shape: &occt::Shape) -> Vec<[f64; 3]> {
    occt::faces(shape)
        .unwrap()
        .into_iter()
        .filter(|face| face.planar)
        .map(|face| face.center)
        .collect()
}
fn axes(shape: &occt::Shape) -> Vec<SnapData> {
    of(shape, |k| *k == SnapType::Axis)
}

fn near(a: [f64; 3], b: [f64; 3]) -> bool {
    a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-7)
}
fn has(points: &[SnapData], at: [f64; 3]) -> bool {
    points.iter().any(|s| near(s.point, at))
}

#[test]
fn a_box_offers_its_corners_edge_middles_and_face_centres() {
    let shape = occt::make_box(40.0, 30.0, 20.0).unwrap();
    assert_eq!(
        (
            corners(&shape).len(),
            midpoints(&shape).len(),
            face_centers(&shape).len()
        ),
        (8, 12, 6)
    );
    assert!(has(&corners(&shape), [40.0, 30.0, 20.0]));
    assert!(has(&midpoints(&shape), [20.0, 0.0, 0.0]));
    assert!(
        face_centers(&shape)
            .iter()
            .any(|c| near(*c, [20.0, 15.0, 20.0]))
    );
    assert!(centers(&shape).is_empty() && axes(&shape).is_empty());
    // And its straight edges, end to end.
    let lines = of(&shape, |k| *k == SnapType::Line);
    assert_eq!(lines.len(), 12);
    assert!(
        lines
            .iter()
            .all(|l| corners(&shape).iter().any(|c| near(c.point, l.point))
                && corners(&shape).iter().any(|c| near(c.point, l.end)))
    );
    // Each midpoint names the edge it is on.
    for snap in midpoints(&shape) {
        let curve = &occt::edge_fingerprints(&shape).unwrap()[snap.edge as usize].curve;
        assert!(near(curve.center, snap.point), "edge {}", snap.edge);
    }
}

#[test]
fn a_cylinder_offers_its_ring_centres_and_its_axis() {
    let shape = occt::make_cylinder(5.0, 10.0).unwrap();
    let rings = centers(&shape);
    assert!(has(&rings, [0.0, 0.0, 0.0]) && has(&rings, [0.0, 0.0, 10.0]));
    assert!(rings.iter().all(|s| (s.radius - 5.0).abs() < 1e-9));
    let axis = axes(&shape);
    assert_eq!(axis.len(), 1);
    assert!(near(axis[0].point, [0.0, 0.0, 0.0]) && near(axis[0].end, [0.0, 0.0, 10.0]));
    // The rings are closed: no midpoint on them; the seam line has one.
    assert!(
        midpoints(&shape)
            .iter()
            .all(|s| (s.point[2] - 5.0).abs() < 1e-7)
    );
}

/// An arc's centre is its circle's, not its weighted middle, and its midpoint lies on the arc.
#[test]
fn a_rounded_edge_offers_the_exact_arc_centre_and_middle() {
    let block = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let upright = occt::edge_fingerprints(&block)
        .unwrap()
        .iter()
        .position(|e| near(e.curve.center, [0.0, 0.0, 10.0]))
        .expect("the upright edge at the origin") as u32;
    let rounded = occt::finish_edges(&block, &[upright], 4.0, true).unwrap();
    let rings = centers(&rounded);
    assert!(
        has(&rings, [4.0, 4.0, 0.0]) && has(&rings, [4.0, 4.0, 20.0]),
        "{rings:?}"
    );
    // The quarter arcs' middles: 4 mm from their centres, at 225°.
    let offset = 4.0 - 4.0 * std::f64::consts::FRAC_1_SQRT_2;
    for z in [0.0, 20.0] {
        assert!(has(&midpoints(&rounded), [offset, offset, z]), "z {z}");
    }
}

#[test]
fn a_moved_and_turned_part_offers_its_points_where_it_is() {
    let block = occt::make_box(10.0, 20.0, 5.0).unwrap();
    // A quarter turn about Z, then 100 along X.
    let turned = occt::located(
        &block,
        &[
            0.0, -1.0, 0.0, 100.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0,
        ],
    )
    .unwrap();
    assert!(
        has(&corners(&turned), [80.0, 10.0, 5.0]),
        "{:?}",
        corners(&turned)
    );
    assert!(
        face_centers(&turned)
            .iter()
            .any(|c| near(*c, [90.0, 5.0, 5.0]))
    );
}

#[test]
fn a_part_with_many_faces_offers_every_point() {
    // A 100-sided prism: past the 80 faces and 240 edges where the window's old mesh snaps stopped.
    let mut model = scad::document::Model::empty();
    let (_, prism) = scad::rebuild::create_primitive(
        &mut model,
        "polygon_prism",
        serde_json::json!({ "sides": 100, "across_flats": "60 mm", "height": "8 mm" }),
    )
    .unwrap();
    assert_eq!(
        (
            corners(&prism).len(),
            midpoints(&prism).len(),
            face_centers(&prism).len()
        ),
        (200, 300, 102)
    );
}

/// A point picked on the on-screen mesh of a curve lands exactly on the curve.
#[test]
fn the_nearest_point_is_on_the_exact_surface() {
    let shape = occt::make_cylinder(5.0, 10.0).unwrap();
    let side = (0..occt::faces(&shape).unwrap().len() as u32)
        .find(|i| occt::face_fingerprint(&shape, *i).unwrap().geometry == "cylinder")
        .unwrap();
    // As a mesh chord would give it: a little inside the surface.
    let face = occt::sub_face(&shape, side).unwrap();
    let at = occt::closest_point(&face, &[3.5, 3.5, 4.0]).unwrap();
    assert!(
        (at[0].hypot(at[1]) - 5.0).abs() < 1e-9 && (at[2] - 4.0).abs() < 1e-9,
        "{at:?}"
    );
}

/// A midpoint's edge number is the same edge in the on-screen mesh, so the window can light it up.
#[test]
fn each_midpoint_lies_on_the_same_numbered_edge_of_the_mesh() {
    let block = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let rounded = occt::finish_edges(&block, &[0, 5], 3.0, true).unwrap();
    let mesh = occt::mesh(&rounded, 0.05, 0.2).unwrap();
    let point =
        |i: usize| -> [f64; 3] { std::array::from_fn(|k| f64::from(mesh.edge_points[i * 3 + k])) };
    // Distance from p to the segment a-b.
    let off = |p: [f64; 3], a: [f64; 3], b: [f64; 3]| {
        let ab: [f64; 3] = std::array::from_fn(|k| b[k] - a[k]);
        let along = (0..3).map(|k| (p[k] - a[k]) * ab[k]).sum::<f64>()
            / ab.iter().map(|v| v * v).sum::<f64>().max(1e-12);
        let t = along.clamp(0.0, 1.0);
        (0..3)
            .map(|k| (p[k] - a[k] - ab[k] * t).powi(2))
            .sum::<f64>()
            .sqrt()
    };
    let found = midpoints(&rounded);
    assert!(found.len() > 12);
    for snap in found {
        let edge = snap.edge as usize;
        let (first, end) = (
            mesh.edge_start[edge] as usize,
            mesh.edge_start[edge + 1] as usize,
        );
        let nearest = (first..end - 1)
            .map(|i| off(snap.point, point(i), point(i + 1)))
            .fold(f64::INFINITY, f64::min);
        assert!(nearest < 0.06, "edge {edge}: {nearest}");
    }
}

/// Construction geometry reaches the window as reference points to snap to.
#[test]
fn a_construction_point_offers_its_position() {
    let mut model = scad::document::Model::empty();
    model
        .add_construction(
            "construction_point",
            &[],
            &[],
            serde_json::json!({ "x": "60 mm", "y": "5 mm", "z": "-2 mm" }),
            &[],
            &Default::default(),
        )
        .unwrap();
    let point = model.steps().pop().unwrap().reference_point;
    assert_eq!(point, Some(vec![60.0, 5.0, -2.0]));
}
