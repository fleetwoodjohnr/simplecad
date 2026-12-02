//! Connect (brief §6): where two parts could be joined, so the faces needn't be clicked.

use occt::{CylinderData, Shape};

/// Flat faces of `first` and `second` that touch, face to face, the largest shared area first. Only parts that touch:
/// joining seats the first part by centring it on the second face, so what parts that are apart would share isn't
/// known beforehand.
pub fn contact_faces(first: &Shape, second: &Shape) -> Result<Vec<occt::ContactPair>, String> {
    let faces = |shape: &Shape| -> Result<_, String> {
        let mut all = occt::shapes_new();
        for index in 0..occt::faces(shape).map_err(message)?.len() as u32 {
            let face = occt::sub_face(shape, index).map_err(message)?;
            occt::shapes_push(all.pin_mut(), &face);
        }
        Ok(all)
    };
    let (first, second) = (faces(first)?, faces(second)?);
    occt::contact_pairs(&first, &second).map_err(message)
}

/// A shaft on one part and a hole on the other, on one axis, overlapping along it and near enough in size for a
/// thread: (face of `first`, face of `second`), the longest overlap first.
pub fn threaded_faces(first: &Shape, second: &Shape) -> Result<Vec<(u32, u32)>, String> {
    let round = |shape: &Shape| -> Result<Vec<(u32, CylinderData)>, String> {
        let mut found = Vec::new();
        for index in 0..occt::faces(shape).map_err(message)?.len() as u32 {
            let face = occt::sub_face(shape, index).map_err(message)?;
            let data = occt::cylinder_data(&face).map_err(message)?;
            if data.cylindrical {
                found.push((index, data));
            }
        }
        Ok(found)
    };
    let others = round(second)?;
    let mut pairs = Vec::new();
    for (a, one) in round(first)? {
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

fn message(error: occt::Exception) -> String {
    error.what().to_owned()
}
