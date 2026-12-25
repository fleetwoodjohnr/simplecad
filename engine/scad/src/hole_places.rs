//! Where a hole step's holes go on a flat face (brief §11): places measured from the face's middle along its two
//! directions, so they follow the face; the one a new hole takes; and how a preview rates each.

use crate::align::FaceFrame;

/// The most holes one step drills.
pub(crate) const MOST: usize = 64;
/// The least wall a hole should leave to the face's edge or to another hole, mm.
const WALL: f64 = 0.8;

/// Whether a point lies on the face, to 0.001 mm: a clicked point comes from the display mesh, which keeps fewer
/// digits than the model.
pub(crate) fn on_face(face: &occt::Shape, point: [f64; 3]) -> bool {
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

/// What a preview reports of the places: the face's frame, each place's rating, and where it is in the model.
pub(crate) fn spots_note(
    frame: &FaceFrame,
    radius: f64,
    places: &[[f64; 2]],
    ratings: &[Rating],
) -> serde_json::Value {
    let spots: Vec<serde_json::Value> = places
        .iter()
        .zip(ratings)
        .map(|(&[u, v], rated)| {
            let status = ["ok", "thin", "invalid"][usize::from(rated.rating)];
            serde_json::json!({ "uv": [u, v], "at": frame.point(u, v), "along": frame.u,
                "status": status, "why": rated.why })
        })
        .collect();
    serde_json::json!({ "joints": { "origin": frame.center, "u": frame.u, "v": frame.v,
        "normal": frame.normal, "extent": frame.extent, "middle": [0.0, 0.0],
        "footprint": [2.0 * radius, 2.0 * radius],
        "byHand": places != [[0.0, 0.0]], "spots": spots } })
}

/// A cylinder's side, for holes aimed at its axis: places are an angle about the axis, from the surface's own zero
/// (so it turns with the part), and a distance along it from one end. A new hole counts from the end that is then the
/// lower one (for a level axis, the one toward -X, or -Y); the step keeps which end that was (`far_end`).
pub(crate) struct RoundFace {
    origin: [f64; 3],
    pub(crate) axis: [f64; 3],
    x: [f64; 3],
    y: [f64; 3],
    pub(crate) radius: f64,
    pub(crate) length: f64,
    /// Distances count from the end the surface's own axis finishes at, not the one it starts at.
    pub(crate) far_end: bool,
    /// A bore, drilled outward into the wall around it.
    pub(crate) internal: bool,
}

impl RoundFace {
    /// `far_end` as a saved step keeps it; a new hole counts from whichever end is lower now.
    pub(crate) fn of(face: &occt::Shape, far_end: Option<bool>) -> Option<Self> {
        let data = occt::cylinder_data(face)
            .ok()
            .filter(|data| data.cylindrical)?;
        let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let unit = |a: [f64; 3]| a.map(|value| value / dot(a, a).sqrt());
        let mut axis = unit(data.direction);
        let mut origin = data.origin;
        // The kernel's own axis may point either way (a drilled bore's points down).
        let far_end = far_end.unwrap_or_else(|| {
            let decides = [axis[2], axis[0], axis[1]]
                .into_iter()
                .find(|part| part.abs() > 1e-6);
            decides.is_some_and(|part| part < 0.0)
        });
        if far_end {
            origin = std::array::from_fn(|i| origin[i] + axis[i] * data.length);
            axis = axis.map(|part| -part);
        }
        // Square to the axis already, but for rounding.
        let lean = dot(data.x_direction, axis);
        let x = unit(std::array::from_fn(|i| {
            data.x_direction[i] - lean * axis[i]
        }));
        let y = [
            axis[1] * x[2] - axis[2] * x[1],
            axis[2] * x[0] - axis[0] * x[2],
            axis[0] * x[1] - axis[1] * x[0],
        ];
        Some(RoundFace {
            origin,
            axis,
            x,
            y,
            radius: data.radius,
            length: data.length,
            far_end,
            internal: data.internal,
        })
    }

    /// The way out from the axis at `around` degrees.
    fn radial(&self, around: f64) -> [f64; 3] {
        let (sin, cos) = around.to_radians().sin_cos();
        std::array::from_fn(|i| cos * self.x[i] + sin * self.y[i])
    }

    pub(crate) fn point(&self, around: f64, along: f64) -> [f64; 3] {
        let out = self.radial(around);
        std::array::from_fn(|i| self.origin[i] + self.axis[i] * along + out[i] * self.radius)
    }

    /// The way into the material at `around`: toward the axis, or away from it in a bore.
    pub(crate) fn inward(&self, around: f64) -> [f64; 3] {
        let out = self.radial(around);
        if self.internal {
            out
        } else {
            out.map(|value| -value)
        }
    }

    /// A point on the face as (degrees around, mm along).
    pub(crate) fn place(&self, point: [f64; 3]) -> (f64, f64) {
        let from: [f64; 3] = std::array::from_fn(|i| point[i] - self.origin[i]);
        let part = |along: [f64; 3]| from[0] * along[0] + from[1] * along[1] + from[2] * along[2];
        (
            part(self.y).atan2(part(self.x)).to_degrees(),
            part(self.axis),
        )
    }

    /// How a hole `reach` wide from its middle rates at `along`, where `at` is on the face or not.
    pub(crate) fn rate(&self, face: &occt::Shape, at: [f64; 3], along: f64, reach: f64) -> Rating {
        let (rating, why) = if !on_face(face, at) {
            (
                2,
                "The hole is off the round face: there's nothing there to drill.".to_string(),
            )
        } else if along - reach < 0.0 || along + reach > self.length {
            (
                1,
                "The hole breaks out of an end of the round face.".to_string(),
            )
        } else if along - reach < WALL || along + reach > self.length - WALL {
            (
                1,
                format!("The hole leaves a wall under {WALL} mm to an end."),
            )
        } else {
            (0, String::new())
        };
        Rating { rating, why }
    }
}
