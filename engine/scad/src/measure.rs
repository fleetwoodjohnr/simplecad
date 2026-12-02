//! Measurements on the same OCCT shapes the modeling worker edits.

use occt::Shape;

pub struct Reading {
    pub label: &'static str,
    pub values: Vec<f64>,
    pub unit: &'static str,
}

/// What of a body is measured: all of it, or one face, edge or vertex (in `TopExp::MapShapes` order).
#[derive(Clone, Copy)]
pub enum Pick {
    Body,
    Face(u32),
    Edge(u32),
    Vertex(u32),
}

struct Selected<'a> {
    body: &'a Shape,
    pick: Pick,
    face: Option<occt::UniquePtr<Shape>>,
    index: Option<u32>,
    /// The picked edge or vertex.
    part: Option<occt::UniquePtr<Shape>>,
}

impl Selected<'_> {
    fn shape(&self) -> &Shape {
        self.face
            .as_deref()
            .or(self.part.as_deref())
            .unwrap_or(self.body)
    }

    /// A picked cylinder's axis: a point on it and its direction.
    fn axis(&self) -> Result<Option<Line>, occt::Exception> {
        let (Some(face), Some(index)) = (&self.face, self.index) else {
            return Ok(None);
        };
        if occt::face_fingerprint(self.body, index)?.geometry != "cylinder" {
            return Ok(None);
        }
        let cylinder = occt::cylinder_data(face)?;
        Ok(Some((cylinder.origin, cylinder.direction)))
    }

    /// A picked straight edge's two ends.
    fn line(&self) -> Option<Line> {
        let Pick::Edge(index) = self.pick else {
            return None;
        };
        let edge = occt::hinge_edge(self.body, index).ok()?;
        edge.straight.then_some((edge.start, edge.end))
    }

    fn center(&self) -> Result<Option<Vec<f64>>, occt::Exception> {
        match self.pick {
            Pick::Edge(index) => {
                let edge = &occt::edge_fingerprints(self.body)?[index as usize].curve;
                return Ok(Some(edge.center.into()));
            }
            Pick::Vertex(index) => {
                return Ok(Some(
                    occt::vertex_fingerprints(self.body)?[index as usize]
                        .center
                        .into(),
                ));
            }
            _ => {}
        }
        if let Some(face) = &self.face {
            let plane = occt::plane_frame(face)?;
            if plane.planar {
                return Ok(Some(plane.center.into()));
            }
            if let Some(index) = self.index
                && occt::face_fingerprint(self.body, index)?.geometry == "cylinder"
            {
                let cylinder = occt::cylinder_data(face)?;
                return Ok(Some(
                    (0..3)
                        .map(|axis| {
                            cylinder.origin[axis] + cylinder.direction[axis] * cylinder.length / 2.0
                        })
                        .collect(),
                ));
            }
            return Ok(None);
        }
        let center = occt::volume_center(self.body)?;
        Ok((center.len() == 3).then_some(center))
    }
}

/// Two points: a straight edge's ends, or a point on an axis and its direction.
type Line = ([f64; 3], [f64; 3]);

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter().zip(b).map(|(a, b)| a * b).sum()
}
fn minus(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn length(a: [f64; 3]) -> f64 {
    dot(a, a).sqrt()
}
/// The angle between two vectors, degrees.
fn angle(a: [f64; 3], b: [f64; 3]) -> f64 {
    (dot(a, b) / (length(a) * length(b)))
        .clamp(-1.0, 1.0)
        .acos()
        .to_degrees()
}

fn reading(label: &'static str, value: f64, unit: &'static str) -> Reading {
    Reading {
        label,
        values: vec![value],
        unit,
    }
}

fn vector(label: &'static str, values: Vec<f64>, unit: &'static str) -> Reading {
    Reading {
        label,
        values,
        unit,
    }
}

fn extent(bounds: &[f64]) -> Vec<f64> {
    (0..3).map(|axis| bounds[axis + 3] - bounds[axis]).collect()
}

fn single(part: &Selected<'_>) -> Result<Vec<Reading>, occt::Exception> {
    let shape = part.shape();
    match part.pick {
        Pick::Edge(index) => {
            let edge = &occt::edge_fingerprints(part.body)?[index as usize].curve;
            let mut result = vec![reading("Length", edge.measure, "mm")];
            if edge.has_radius {
                result.push(reading("Radius", edge.radius, "mm"));
                result.push(reading("Diameter", edge.radius * 2.0, "mm"));
            }
            return Ok(result);
        }
        Pick::Vertex(_) => {
            return Ok(vec![vector(
                "Position",
                part.center()?.unwrap_or_default(),
                "mm",
            )]);
        }
        _ => {}
    }
    if let (Some(face), Some(index)) = (&part.face, part.index) {
        let data = occt::face_fingerprint(part.body, index)?;
        let area = reading("Area", occt::surface_area(shape)?, "mm²");
        if data.geometry == "cylinder" {
            let cylinder = occt::cylinder_data(face)?;
            return Ok(vec![
                reading("Diameter", cylinder.radius * 2.0, "mm"),
                reading("Radius", cylinder.radius, "mm"),
                reading("Length", cylinder.length, "mm"),
                vector("Axis", cylinder.direction.into(), ""),
                area,
            ]);
        }
        if data.geometry == "sphere" && data.has_radius {
            return Ok(vec![
                reading("Radius", data.radius, "mm"),
                reading("Diameter", data.radius * 2.0, "mm"),
                area,
            ]);
        }
        let plane = occt::plane_frame(face)?;
        let mut result = vec![area];
        if plane.planar {
            let mut span = extent(&occt::bounds(face)?);
            span.sort_by(|a, b| b.total_cmp(a));
            span.truncate(2);
            result.push(vector("Centre", plane.center.into(), "mm"));
            result.push(vector("Normal", plane.normal.into(), ""));
            result.push(vector("Extent", span, "mm"));
        }
        return Ok(result);
    }
    let mut result = vec![
        reading("Volume", occt::volume(shape).abs(), "mm³"),
        reading("Surface area", occt::surface_area(shape)?, "mm²"),
        vector("Bounding box", extent(&occt::bounds(shape)?), "mm"),
    ];
    if let Some(center) = part.center()? {
        result.push(vector("Centre of mass", center, "mm"));
    }
    Ok(result)
}

fn pair(first: &Selected<'_>, second: &Selected<'_>) -> Result<Vec<Reading>, occt::Exception> {
    let mut result = Vec::new();
    if let Ok(gap) = occt::minimum_distance(first.shape(), second.shape()) {
        result.push(reading(
            if gap > 1e-9 {
                "Minimum distance"
            } else {
                "Touching"
            },
            gap,
            "mm",
        ));
    }
    if let (Some(a), Some(b)) = (first.center()?, second.center()?) {
        let delta: Vec<f64> = a.iter().zip(b).map(|(a, b)| (a - b).abs()).collect();
        result.push(reading(
            "Centre distance",
            delta
                .iter()
                .map(|distance| distance * distance)
                .sum::<f64>()
                .sqrt(),
            "mm",
        ));
        for (label, distance) in ["ΔX", "ΔY", "ΔZ"].into_iter().zip(delta) {
            if distance > 1e-9 {
                result.push(reading(label, distance, "mm"));
            }
        }
    }
    // Holes and shafts: how far apart their axes are (not their middles, which differ with depth), and the angle between them.
    if let (Some((a, a_direction)), Some((b, b_direction))) = (first.axis()?, second.axis()?) {
        let across = cross(a_direction, b_direction);
        let apart = minus(b, a);
        let distance = if length(across) < 1e-9 {
            length(cross(apart, a_direction)) / length(a_direction)
        } else {
            dot(apart, across).abs() / length(across)
        };
        result.push(reading("Axis distance", distance, "mm"));
        let turned = angle(a_direction, b_direction);
        let turned = turned.min(180.0 - turned);
        if turned > 1e-6 {
            result.push(reading("Axis angle", turned, "°"));
        }
    }
    // Straight edges: the angle at the corner they share, else the angle between the lines they lie on.
    if let (Some((a, b)), Some((c, d))) = (first.line(), second.line()) {
        let shared = [(a, b), (b, a)].into_iter().find_map(|(from, to)| {
            [(c, d), (d, c)]
                .into_iter()
                .find(|&(other, _)| length(minus(from, other)) < 1e-9)
                .map(|(_, away)| (minus(to, from), minus(away, from)))
        });
        match shared {
            Some((u, v)) => result.push(reading("Angle", angle(u, v), "°")),
            None => {
                let turned = angle(minus(b, a), minus(d, c));
                result.push(reading(
                    "Angle between lines",
                    turned.min(180.0 - turned),
                    "°",
                ));
            }
        }
    }
    if let (Some(a), Some(b)) = (&first.face, &second.face) {
        let (a, b) = (occt::plane_frame(a)?, occt::plane_frame(b)?);
        if a.planar && b.planar && dot(a.normal, b.normal).abs() > 1.0 - 1e-9 {
            // Parallel flat faces: how far apart their planes are, which is not the nearest the faces come to each other
            // where they do not overlap.
            result.push(reading(
                "Distance between planes",
                dot(minus(b.center, a.center), a.normal).abs(),
                "mm",
            ));
        }
        if a.planar && b.planar {
            let dot = a
                .normal
                .into_iter()
                .zip(b.normal)
                .map(|(a, b)| a * b)
                .sum::<f64>();
            result.push(reading(
                "Angle",
                dot.abs().min(1.0).acos().to_degrees(),
                "°",
            ));
        }
    }
    Ok(result)
}

pub fn measure(parts: &[(&Shape, Pick)]) -> Result<Vec<Reading>, occt::Exception> {
    let parts = parts
        .iter()
        .map(|&(body, pick)| {
            let index = match pick {
                Pick::Face(index) => Some(index),
                _ => None,
            };
            Ok(Selected {
                body,
                pick,
                index,
                face: index.map(|index| occt::sub_face(body, index)).transpose()?,
                part: match pick {
                    Pick::Edge(index) => Some(occt::sub_edge(body, index)?),
                    Pick::Vertex(index) => Some(occt::sub_vertex(body, index)?),
                    _ => None,
                },
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    match parts.as_slice() {
        [] => Ok(Vec::new()),
        [part] => single(part),
        [first, second] => pair(first, second),
        _ => {
            let mut overall = vec![f64::INFINITY; 3];
            overall.extend([f64::NEG_INFINITY; 3]);
            for part in &parts {
                let bounds = occt::bounds(part.shape())?;
                for axis in 0..3 {
                    overall[axis] = overall[axis].min(bounds[axis]);
                    overall[axis + 3] = overall[axis + 3].max(bounds[axis + 3]);
                }
            }
            Ok(vec![vector("Overall extent", extent(&overall), "mm")])
        }
    }
}

/// SimpleCAD 0.4's `printing.check_thin_walls`: the least gap between two planar faces facing each other,
/// none when no such pair is apart. ponytail: pairwise over planar faces, as 0.4 is; a medial axis would
/// find thin curved walls too.
pub fn thinnest_wall(shape: &Shape) -> Result<Option<f64>, occt::Exception> {
    let mut planes = Vec::new();
    for index in 0..occt::faces(shape)?.len() as u32 {
        let print = occt::face_fingerprint(shape, index)?;
        if print.geometry == "plane" && print.has_direction {
            planes.push((index, print));
        }
    }
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let mut thinnest: Option<f64> = None;
    for (i, (first, a)) in planes.iter().enumerate() {
        for (second, b) in &planes[i + 1..] {
            if dot(a.direction, b.direction) > -0.999 {
                continue;
            }
            // The faces are no nearer than their planes: skip a pair that cannot beat the thinnest so far.
            let offset = [
                b.center[0] - a.center[0],
                b.center[1] - a.center[1],
                b.center[2] - a.center[2],
            ];
            if thinnest.is_some_and(|least| dot(offset, a.direction).abs() >= least) {
                continue;
            }
            let Ok(gap) = occt::minimum_distance(
                &*occt::sub_face(shape, *first)?,
                &*occt::sub_face(shape, *second)?,
            ) else {
                continue;
            };
            if gap > 1e-6 && thinnest.is_none_or(|least| gap < least) {
                thinnest = Some(gap);
            }
        }
    }
    Ok(thinnest)
}

/// `printing.check_tiny_features`: the lengths of the edges shorter than `minimum`.
pub fn short_edges(shape: &Shape, minimum: f64) -> Result<Vec<f64>, occt::Exception> {
    Ok(occt::edge_fingerprints(shape)?
        .into_iter()
        .map(|edge| edge.curve.measure)
        .filter(|&length| length > 0.0 && length < minimum)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn find<'a>(readings: &'a [Reading], label: &str) -> &'a [f64] {
        &readings.iter().find(|r| r.label == label).unwrap().values
    }

    #[test]
    fn edges_and_vertices_measure_alone_and_against_each_other() {
        let cube = occt::make_box(10.0, 20.0, 30.0).unwrap();
        let lengths: Vec<f64> = (0..12)
            .map(|edge| find(&measure(&[(&cube, Pick::Edge(edge))]).unwrap(), "Length")[0])
            .collect();
        for side in [10.0, 20.0, 30.0] {
            assert_eq!(
                lengths.iter().filter(|l| (*l - side).abs() < 1e-9).count(),
                4
            );
        }
        let rim = occt::make_cylinder(4.0, 7.0).unwrap();
        let circle = (0..occt::edge_fingerprints(&rim).unwrap().len() as u32)
            .find(|&edge| {
                occt::edge_fingerprints(&rim).unwrap()[edge as usize]
                    .curve
                    .has_radius
            })
            .unwrap();
        let readings = measure(&[(&rim, Pick::Edge(circle))]).unwrap();
        assert!((find(&readings, "Radius")[0] - 4.0).abs() < 1e-9);
        assert!((find(&readings, "Diameter")[0] - 8.0).abs() < 1e-9);

        let corners = occt::vertex_fingerprints(&cube).unwrap();
        let origin = corners.iter().position(|v| v.center == [0.0; 3]).unwrap() as u32;
        let far = corners
            .iter()
            .position(|v| v.center == [10.0, 20.0, 30.0])
            .unwrap() as u32;
        let position = measure(&[(&cube, Pick::Vertex(far))]).unwrap();
        assert_eq!(find(&position, "Position"), [10.0, 20.0, 30.0]);
        let apart = measure(&[(&cube, Pick::Vertex(origin)), (&cube, Pick::Vertex(far))]).unwrap();
        assert!((find(&apart, "Minimum distance")[0] - 1400f64.sqrt()).abs() < 1e-9);
    }
}
