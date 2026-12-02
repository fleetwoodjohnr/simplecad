//! Align (brief §5) lines parts up by their true extents, which the engine gives it.

use scad::align::exact_bounds;

/// A drawn part is meshed, and `occt::bounds` then measures the mesh: on this cylinder it is 0.047 mm off, which
/// "align left" would carry into the part's place.
#[test]
fn extents_are_the_geometrys_own_even_once_a_round_part_is_drawn() {
    // Turned a little about its axis, so that no chord of the mesh runs square to X or Y.
    let turn = occt::trsf_rotation(&[0.0; 3], &[0.0, 0.0, 1.0], 10f64.to_radians()).unwrap();
    let cylinder =
        occt::transform_shape(&occt::make_cylinder(7.0, 12.0).unwrap(), &turn, true).unwrap();
    let mesh = occt::mesh(&cylinder, 0.1, 0.5).unwrap();
    assert!(!mesh.positions.is_empty());
    let exact = exact_bounds(&cylinder).unwrap();
    let measured = occt::bounds(&cylinder).unwrap();
    assert!(
        (measured[0] + 7.0).abs() > 0.01,
        "the case this guards against: {measured:?}"
    );
    for (got, want) in exact.iter().zip([-7.0, -7.0, 0.0, 7.0, 7.0, 12.0]) {
        assert!((got - want).abs() < 1e-6, "{exact:?}");
    }
}

/// A large mesh import is only triangles, with no surface behind them: it has to be measured by them.
#[test]
fn a_display_only_mesh_is_measured_by_its_triangles() {
    // A tetrahedron with corners at the origin and 10 along each axis, moved to x = 20; no face boundaries, so it
    // is kept as a mesh.
    let points = [
        20.0, 0.0, 0.0, 30.0, 0.0, 0.0, 20.0, 10.0, 0.0, 20.0, 0.0, 10.0,
    ];
    let triangles = [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3];
    let mesh = occt::import_mesh(&points, &triangles, &[]).unwrap().shape;
    let found = exact_bounds(&mesh).unwrap();
    for (got, want) in found.iter().zip([20.0, 0.0, 0.0, 30.0, 10.0, 10.0]) {
        assert!((got - want).abs() < 1e-6, "{found:?}");
    }
}
