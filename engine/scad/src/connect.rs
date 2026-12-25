//! Connect (brief §6): where two parts could be joined, so the faces needn't be clicked.

use occt::{CylinderData, Shape};

/// Flat faces of `first` and `second` that touch, face to face, the largest shared area first. Only parts that touch:
/// joining seats the first part by centring it on the second face, so what parts that are apart would share isn't
/// known beforehand.
pub fn contact_faces(first: &Shape, second: &Shape) -> Result<Vec<occt::ContactPair>, String> {
    let first = occt::sub_faces(first).map_err(message)?;
    let second = occt::sub_faces(second).map_err(message)?;
    occt::contact_pairs(&first, &second).map_err(message)
}

/// The cylindrical faces of `shape`.
fn cylinders(shape: &Shape) -> Result<Vec<(u32, CylinderData)>, String> {
    let all = occt::cylinders(shape).map_err(message)?;
    Ok((0..)
        .zip(all)
        .filter(|(_, data)| data.cylindrical)
        .collect())
}

/// A shaft on one part and a hole on the other, on one axis, overlapping along it and near enough in size for a
/// thread: (face of `first`, face of `second`), the longest overlap first.
pub fn threaded_faces(first: &Shape, second: &Shape) -> Result<Vec<(u32, u32)>, String> {
    let others = cylinders(second)?;
    let mut pairs = Vec::new();
    for (a, one) in cylinders(first)? {
        for (b, other) in &others {
            if one.internal == other.internal || (one.radius - other.radius).abs() > 2.0 {
                continue;
            }
            let along = |p: [f64; 3]| {
                (0..3)
                    .map(|i| (p[i] - one.origin[i]) * one.direction[i])
                    .sum::<f64>()
            };
            let from_axis = |p: [f64; 3]| {
                let at = along(p);
                (0..3)
                    .map(|i| (p[i] - one.origin[i] - one.direction[i] * at).powi(2))
                    .sum::<f64>()
                    .sqrt()
            };
            let parallel = (0..3)
                .map(|i| one.direction[i] * other.direction[i])
                .sum::<f64>()
                .abs()
                > 0.999;
            if !parallel || from_axis(other.origin) > 0.05 {
                continue;
            }
            let end: [f64; 3] =
                std::array::from_fn(|i| other.origin[i] + other.direction[i] * other.length);
            let (low, high) = (
                along(other.origin).min(along(end)),
                along(other.origin).max(along(end)),
            );
            let overlap = high.min(one.length) - low.max(0.0);
            if overlap > 0.5 {
                pairs.push((overlap, a, *b));
            }
        }
    }
    pairs.sort_by(|x, y| y.0.total_cmp(&x.0));
    Ok(pairs.into_iter().map(|(_, a, b)| (a, b)).collect())
}

/// A shaft and a hole near enough in size to go together: the round faces of the part moved and of the one it goes to,
/// and the concentric placement's `flip` and `offset` that put it in.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RoundFit {
    pub moving: u32,
    pub target: u32,
    pub flip: bool,
    pub offset: f64,
}

/// The flat faces at a round face's two ends, start then end: whether each faces out, away from the round face (a
/// shaft's tip, a hole's mouth), or back along it (the shoulder a shaft stands on, a hole's floor).
fn ends(shape: &Shape, face: u32, round: &CylinderData) -> Result<[Option<bool>; 2], String> {
    let along = |v: [f64; 3]| (0..3).map(|i| v[i] * round.direction[i]).sum::<f64>();
    let mut found = [None, None];
    for next in occt::neighbour_faces(shape, face).map_err(message)? {
        let face = occt::sub_face(shape, next).map_err(message)?;
        let flat = occt::plane_frame(&face).map_err(message)?;
        let facing = along(flat.normal);
        if !flat.planar || facing.abs() < 0.999 {
            continue;
        }
        let end = usize::from(along(flat.center) - along(round.origin) > round.length / 2.0);
        found[end] = Some((facing > 0.0) == (end == 1));
    }
    Ok(found)
}

/// Where `moving` would go into, or over, a round part of `target`, wherever the two are now: the closest in size first,
/// then the longest. A shaft's shoulder meets the hole's mouth; one without a shoulder, or too long, goes to the floor.
pub fn round_fits(moving: &Shape, target: &Shape) -> Result<Vec<RoundFit>, String> {
    let near = |a: f64, b: f64| (a - b).abs() <= f64::max(1.0, a.max(b) * 0.15);
    // Rounded corners are no shaft: at least half the way round.
    let round = |shape: &Shape| -> Result<Vec<_>, String> {
        let mut all = cylinders(shape)?;
        all.retain(|(_, data)| data.around > std::f64::consts::PI * 0.99);
        Ok(all)
    };
    let others = round(target)?;
    let mut pairs = Vec::new();
    for (a, one) in round(moving)? {
        for (b, other) in &others {
            if one.internal == other.internal {
                continue;
            }
            let (hole, shaft) = if one.internal {
                (one.radius, other.radius)
            } else {
                (other.radius, one.radius)
            };
            if hole - shaft > -0.05 && near(hole, shaft) {
                let size = ((hole - shaft).abs() / hole * 1e3).round();
                pairs.push((size, -one.length.min(other.length), (a, one), (*b, *other)));
            }
        }
    }
    pairs.sort_by(|x, y| x.0.total_cmp(&y.0).then(x.1.total_cmp(&y.1)));
    // ponytail: the first three; the rest of a plate's many equal holes are a click away.
    pairs
        .into_iter()
        .take(3)
        .map(|(_, _, (a, one), (b, other))| {
            let (own, there) = (ends(moving, a, &one)?, ends(target, b, &other)?);
            let (shaft, hole) = if one.internal {
                (there, own)
            } else {
                (own, there)
            };
            let at = |ends: [Option<bool>; 2], out| (0..2).filter(move |i| ends[*i] == Some(out));
            let meet = |out: bool| -> Vec<(usize, usize)> {
                at(shaft, out)
                    .flat_map(|end| at(hole, !out).map(move |other| (end, other)))
                    .collect()
            };
            // The ends that meet: a shoulder with each mouth, or a tip with the floor when it gets there first.
            let (long, deep) = if one.internal {
                (other.length, one.length)
            } else {
                (one.length, other.length)
            };
            let floored = at(hole, false).next().is_some() && long > deep;
            let mut meeting = if floored { Vec::new() } else { meet(false) };
            if meeting.is_empty() {
                meeting = meet(true);
            }
            // Of those, one that doesn't turn the part over.
            let same_way = (0..3)
                .map(|i| one.direction[i] * other.direction[i])
                .sum::<f64>()
                >= 0.0;
            let (shaft_end, hole_end) = meeting
                .iter()
                .find(|(shaft, hole)| (shaft == hole) == same_way)
                .or(meeting.first())
                .copied()
                .unwrap_or((0, usize::from(!same_way)));
            let flip = shaft_end != hole_end;
            let (own_end, their_end) = if one.internal {
                (hole_end, shaft_end)
            } else {
                (shaft_end, hole_end)
            };
            let theirs = their_end as f64 * other.length;
            Ok(RoundFit {
                moving: a,
                target: b,
                flip,
                offset: if flip { -theirs } else { theirs } - own_end as f64 * one.length,
            })
        })
        .collect()
}

fn message(error: occt::Exception) -> String {
    error.what().to_owned()
}
