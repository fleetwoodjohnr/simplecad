//! Where a hole step's holes go on a flat face (brief §11): places measured from the face's middle along its two
//! directions, so they follow the face; the one a new hole takes; and how a preview rates each.

use crate::align::FaceFrame;

/// The most holes one step drills.
pub(crate) const MOST: usize = 64;
/// The least wall a hole should leave to the face's edge or to another hole, mm.
const WALL: f64 = 0.8;

/// Whether a point lies on the face, to 0.001 mm: a clicked point comes from the display mesh, which keeps fewer
/// digits than the model.
fn on_face(face: &occt::Shape, point: [f64; 3]) -> bool {
    occt::closest_point(face, &point)
        .is_ok_and(|found| (0..3).map(|i| (found[i] - point[i]).powi(2)).sum::<f64>() < 1e-6)
}

/// A new hole's place: the middle of the face, or, when the middle is empty (a ring, an L), where it was clicked.
pub(crate) fn first_place(
    face: &occt::Shape,
    frame: &FaceFrame,
    click: Option<[f64; 3]>,
) -> Result<[f64; 2], String> {
    if on_face(face, frame.center) {
        return Ok([0.0, 0.0]);
    }
    click
        .filter(|&point| on_face(face, point))
        .map(|point| frame.place(point))
        .ok_or_else(|| "The middle of this face is empty. Click where the hole should go.".into())
}

/// How one place rates: fine (0), a warning (1), or nothing can be drilled there (2), and why.
pub(crate) struct Rating {
    pub rating: u8,
    pub why: String,
}

/// Each place's rating for holes `radius` wide (their recess included). Warnings (edges, walls, holes running into
/// each other) are only looked for when `warn`: a rebuild only needs to know what can't be drilled.
pub(crate) fn rate(
    face: &occt::Shape,
    frame: &FaceFrame,
    places: &[[f64; 2]],
    radius: f64,
    warn: bool,
) -> Vec<Rating> {
    let ring_on_face = |[u, v]: [f64; 2], radius: f64| {
        (0..48).all(|step| {
            let angle = f64::from(step) / 48.0 * std::f64::consts::TAU;
            on_face(
                face,
                frame.point(u + radius * angle.cos(), v + radius * angle.sin()),
            )
        })
    };
    let mut ratings: Vec<Rating> = Vec::new();
    for (i, &place) in places.iter().enumerate() {
        let number = i + 1;
        // The earlier holes that will be drilled, and how far each is.
        let others: Vec<(usize, f64)> = ratings
            .iter()
            .enumerate()
            .filter(|(_, rated)| rated.rating < 2)
            .map(|(j, _)| {
                (
                    j + 1,
                    (places[j][0] - place[0]).hypot(places[j][1] - place[1]),
                )
            })
            .collect();
        let (rating, why) = if !on_face(face, frame.point(place[0], place[1])) {
            (
                2,
                format!("Hole {number} is off the face: there's nothing there to drill."),
            )
        } else if let Some((other, _)) = others.iter().find(|(_, apart)| *apart < 0.01) {
            (
                2,
                format!("Hole {number} is in the same place as hole {other}."),
            )
        } else if !warn {
            (0, String::new())
        } else if !ring_on_face(place, radius) {
            (1, format!("Hole {number} breaks out of the face's edge."))
        } else if let Some((other, _)) = others.iter().find(|(_, apart)| *apart < 2.0 * radius) {
            (
                1,
                format!("Holes {other} and {number} run into each other."),
            )
        } else if !ring_on_face(place, radius + WALL) {
            (
                1,
                format!("Hole {number} leaves a wall under {WALL} mm to the face's edge."),
            )
        } else if let Some((other, _)) = others
            .iter()
            .find(|(_, apart)| *apart < 2.0 * radius + WALL)
        {
            (
                1,
                format!("The wall between holes {other} and {number} is under {WALL} mm."),
            )
        } else {
            (0, String::new())
        };
        ratings.push(Rating { rating, why });
    }
    ratings
}
