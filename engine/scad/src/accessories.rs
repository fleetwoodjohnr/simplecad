//! Printable accessories: an accessory rail (Picatinny/Weaver type), and a knob cap and a guard hood for a slide switch.
//! Each stands on z = 0, centred on X and Y, and is moved by the usual `x`, `y`, `z`.
//!
//! The rail's defaults are MIL-STD-1913 (Figure 1, "Accessory Mounting Rail Profile", Rev. 10 July 1999, read from
//! Wikimedia Commons `File:M1913A_Rail_CrossSection.svg`): overall width .835 in, top flat and neck .617 in, 45° faces
//! .108 in deep, top to the faces' reference line .164 in, top to base .367 in min. Its slots are from Wikipedia
//! ("Picatinny rail"): 0.206 in (5.23 mm) wide on 0.394 in (10.01 mm) centres, 0.118 in (3.00 mm) deep.
//!
//! The switch defaults are the XKB slide switch on the UPS Atlas board, measured from its STEP model: a 3.90 × 3.90 mm
//! lever standing 4.6 mm past the board edge, travelling about 1.8 mm.

use crate::evaluate::Dimension;
use crate::rebuild::{Context, Shape, StepError, failed};
use crate::vector::{V, cross, dot, scale, sub};
use std::f64::consts::PI;
use std::rc::Rc;

fn kernel(error: occt::Exception) -> StepError {
    failed(error.what())
}

type Solid = occt::UniquePtr<occt::Shape>;

pub(crate) fn cut(body: &occt::Shape, tools: &[Solid]) -> Result<Solid, StepError> {
    if tools.is_empty() {
        return occt::transform_shape(body, &occt::trsf_translation(&[0.0; 3]), true)
            .map_err(kernel);
    }
    let mut list = occt::shapes_new();
    for tool in tools {
        occt::shapes_push(list.pin_mut(), tool);
    }
    // One compound tool, as the vent cuts its holes: one boolean however many there are.
    let mut compound = occt::shapes_new();
    occt::shapes_push(compound.pin_mut(), &occt::shapes_compound(&list));
    occt::combine(1, body, &compound, 0.0).map_err(kernel)
}

fn join(body: &occt::Shape, tools: &[Solid]) -> Result<Solid, StepError> {
    let mut list = occt::shapes_new();
    for tool in tools {
        occt::shapes_push(list.pin_mut(), tool);
    }
    occt::combine(0, body, &list, 0.0).map_err(kernel)
}

pub(crate) fn cuboid(low: [f64; 3], high: [f64; 3]) -> Result<Solid, StepError> {
    occt::make_box_between(&low, &high).map_err(kernel)
}

fn placed(ctx: &Context<'_>, shape: &occt::Shape) -> Result<Shape, StepError> {
    let length = |key| ctx.value(key, 0.0, Dimension::Length);
    let place = occt::trsf_translation(&[length("x")?, length("y")?, length("z")?]);
    occt::transform_shape(shape, &place, true)
        .map(Rc::new)
        .map_err(kernel)
}

fn positive(values: &[(f64, &str)]) -> Result<(), StepError> {
    for (value, what) in values {
        if !value.is_finite() || *value <= 0.0 {
            return Err(failed(format!(
                "The {what} must be greater than zero. Enter a positive {what}."
            )));
        }
    }
    Ok(())
}

/// A whole number of things (slots, holes, ridges) from a count input.
fn count(ctx: &Context<'_>, key: &str, default: f64, most: f64) -> Result<usize, StepError> {
    let value = ctx.value(key, default, Dimension::Scalar)?;
    if !value.is_finite() || value < 0.0 || value > most {
        return Err(failed(format!(
            "Use a whole number from 0 to {most} for this count."
        )));
    }
    Ok(value.round() as usize)
}

/// Where `count` things go, `spacing` apart, centred on 0.
fn centred(count: usize, spacing: f64) -> impl Iterator<Item = f64> {
    (0..count).map(move |i| (i as f64 - (count as f64 - 1.0) / 2.0) * spacing)
}

/// An accessory rail along X: the profile, its cross slots, and screw holes on the flats between them.
pub(crate) fn rail(ctx: &Context<'_>) -> Result<Shape, StepError> {
    let length = |key, default| ctx.value(key, default, Dimension::Length);
    let long = length("length", 100.0)?;
    let width = length("width", 21.21)?;
    let top = length("top_width", 15.67)?;
    let edge = length("edge_depth", 4.17)?;
    let height = length("height", 9.32)?;
    let spacing = length("slot_spacing", 10.01)?;
    let slot = length("slot_width", 5.23)?;
    let slot_depth = length("slot_depth", 3.0)?;
    let margin = length("end_margin", 3.0)?;
    let screws = count(ctx, "screw_holes", 0.0, 50.0)?;
    let screw = length("screw_diameter", 3.4)?;
    positive(&[
        (long, "length"),
        (width, "width"),
        (top, "top width"),
        (edge, "edge depth"),
        (height, "height"),
        (spacing, "slot spacing"),
        (slot, "slot width"),
        (slot_depth, "slot depth"),
    ])?;
    let bevel = (width - top) / 2.0;
    if bevel <= 0.0 {
        return Err(failed("The top must be narrower than the rail's width."));
    }
    if edge < bevel {
        return Err(failed(format!(
            "The edge depth must be at least {bevel:.2} mm, where the 45° top faces reach the full width."
        )));
    }
    if height < edge + bevel {
        return Err(failed(format!(
            "The rail must be at least {:.2} mm high to fit its angled edges.",
            edge + bevel
        )));
    }
    if slot_depth >= height {
        return Err(failed("The slots must be shallower than the rail is high."));
    }
    if slot + 0.4 > spacing {
        return Err(failed(format!(
            "A {slot:.2} mm slot does not fit {spacing:.2} mm apart. Use a narrower slot or a wider spacing."
        )));
    }
    if margin < 0.0 {
        return Err(failed("The end margin cannot be negative."));
    }

    // The cross-section (across, up), anticlockwise from the neck's foot; points that meet (no side flat, no neck) once.
    let (w, t) = (width / 2.0, top / 2.0);
    let mut outline: Vec<[f64; 2]> = vec![
        [t, 0.0],
        [t, height - edge - bevel],
        [w, height - edge],
        [w, height - bevel],
        [t, height],
        [-t, height],
        [-w, height - bevel],
        [-w, height - edge],
        [-t, height - edge - bevel],
        [-t, 0.0],
    ];
    outline.dedup_by(|a, b| (a[0] - b[0]).abs() < 1e-9 && (a[1] - b[1]).abs() < 1e-9);
    let flat: Vec<f64> = outline.iter().flatten().copied().collect();
    let profile = occt::polygon_profile(&flat, long).map_err(kernel)?;
    // Profile x, y and its length along z turned to the rail's y, z and x: a third of a turn about (1, 1, 1).
    let turn = occt::trsf_rotation(&[0.0; 3], &[1.0, 1.0, 1.0], 2.0 * PI / 3.0).map_err(kernel)?;
    let profile = occt::transform_shape(&profile, &turn, true).map_err(kernel)?;
    let body = occt::transform_shape(
        &profile,
        &occt::trsf_translation(&[-long / 2.0, 0.0, 0.0]),
        true,
    )
    .map_err(kernel)?;

    let slots = ((long - 2.0 * margin - slot) / spacing).floor() + 1.0;
    let slots = if slots >= 1.0 { slots as usize } else { 0 };
    if slots > 2000 {
        return Err(failed(
            "This rail has too many slots to rebuild. Use a wider spacing.",
        ));
    }
    let mut tools = Vec::with_capacity(slots + screws);
    for x in centred(slots, spacing) {
        tools.push(cuboid(
            [x - slot / 2.0, -w - 1.0, height - slot_depth],
            [x + slot / 2.0, w + 1.0, height + 1.0],
        )?);
    }
    if screws > 0 {
        // On the flats between slots, spread from end to end; a rail without slots has one flat its whole length.
        let flats: Vec<f64> = if slots > 1 {
            centred(slots - 1, spacing).collect()
        } else {
            vec![0.0]
        };
        if screws > flats.len() {
            return Err(failed(format!(
                "Only {} screw hole{} fit between the slots. Use fewer holes or a longer rail.",
                flats.len(),
                if flats.len() == 1 { "" } else { "s" }
            )));
        }
        let room = if slots > 1 {
            spacing - slot
        } else {
            long - 2.0 * margin
        };
        if screw + 0.8 > room || screw + 0.8 > top {
            return Err(failed(format!(
                "A {screw:.2} mm screw hole does not fit on the {:.2} mm flat between slots.",
                room.min(top)
            )));
        }
        for i in 0..screws {
            let at = if screws == 1 {
                flats.len() / 2
            } else {
                (i * (flats.len() - 1) + (screws - 1) / 2) / (screws - 1)
            };
            tools.push(
                occt::make_cylinder_on(
                    &[flats[at], 0.0, -1.0],
                    &[0.0, 0.0, 1.0],
                    screw / 2.0,
                    height + 2.0,
                )
                .map_err(kernel)?,
            );
        }
    }
    let rail = cut(&body, &tools)?;
    placed(ctx, &rail)
}

/// A cap pressed onto a slide switch's lever: printed socket down, with grip ridges across its top.
pub(crate) fn knob(ctx: &Context<'_>) -> Result<Shape, StepError> {
    let length = |key, default| ctx.value(key, default, Dimension::Length);
    let lever_width = length("lever_width", 3.9)?;
    let lever_thickness = length("lever_thickness", 3.9)?;
    let socket = length("socket_depth", 3.5)?;
    let clearance = length("clearance", 0.15)?;
    let width = length("width", 9.0)?;
    let depth = length("depth", 7.0)?;
    let height = length("height", 6.0)?;
    let ridges = count(ctx, "ridges", 3.0, 20.0)?;
    positive(&[
        (lever_width, "lever width"),
        (lever_thickness, "lever thickness"),
        (socket, "socket depth"),
        (width, "cap width"),
        (depth, "cap depth"),
        (height, "cap height"),
    ])?;
    if clearance < 0.0 {
        return Err(failed("The fit clearance cannot be negative."));
    }
    let (hole_w, hole_d) = (
        lever_width + 2.0 * clearance,
        lever_thickness + 2.0 * clearance,
    );
    if hole_w + 1.6 > width || hole_d + 1.6 > depth {
        return Err(failed(format!(
            "The cap must be at least {:.2} × {:.2} mm to leave a 0.8 mm wall round the lever.",
            hole_w + 1.6,
            hole_d + 1.6
        )));
    }
    if socket + 0.8 > height {
        return Err(failed(format!(
            "The cap must be at least {:.2} mm high to close over a {socket:.2} mm socket.",
            socket + 0.8
        )));
    }
    let cap = cuboid(
        [-width / 2.0, -depth / 2.0, 0.0],
        [width / 2.0, depth / 2.0, height],
    )?;
    let pocket = cuboid(
        [-hole_w / 2.0, -hole_d / 2.0, -1.0],
        [hole_w / 2.0, hole_d / 2.0, socket],
    )?;
    let cap = cut(&cap, &[pocket])?;
    if ridges == 0 {
        return placed(ctx, &cap);
    }
    // Ridges 0.8 wide and 0.6 high, across the slide so a thumb pushes it along.
    let pitch = width / ridges as f64;
    if pitch < 1.2 {
        return Err(failed("Too many ridges for this width. Use fewer ridges."));
    }
    let bumps = centred(ridges, pitch)
        .map(|x| {
            cuboid(
                [x - 0.4, -depth / 2.0, height - 0.01],
                [x + 0.4, depth / 2.0, height + 0.6],
            )
        })
        .collect::<Result<Vec<_>, _>>()?;
    let knob = join(&cap, &bumps)?;
    placed(ctx, &knob)
}

/// A slide switch's lever, measured from its end (`switch_fit`): what a knob cap or guard is made to and placed by.
#[derive(Debug, Clone)]
pub struct SwitchFit {
    /// The lever's size along the slide, then across it, mm.
    pub lever: [f64; 2],
    /// How far the lever stands out of the part it comes from, mm.
    pub reach: f64,
    /// The middle of the lever's end, and the way the lever points.
    pub end: V,
    pub normal: V,
    /// The way it slides: along one side of its end.
    pub slide: V,
    /// Whether that is the end face's second side (`v`) rather than its first.
    pub slide_on_v: bool,
    /// The turn about the part's own origin, in degrees about `axis`, that takes a cap or guard made standing on
    /// z = 0 onto the lever: its X along the slide, its Z out along the lever.
    pub axis: V,
    pub angle: f64,
}

/// The lever whose end face `face` on `shape` is, measured. Its end is the clicked face and the flat faces joined to it
/// that face much the same way within 2 mm of it (a ridged end's facets), and between them they face about the way it
/// points. The lever is the end and every face joined to it that, seen that way, stays within `MARGIN` of the outline
/// found so far, so a ridged or rounded end is followed across to its sides; it points the way its two largest flat
/// sides both run (the end's way, when it has no flat sides); its
/// outline is that of its faces reaching to within `TIP` of its tip; and it stands out as far as the nearest of the
/// other faces met (a slot round it, the housing's front). It slides along its more level side unless `slide_on_v`
/// says which.
pub fn switch_fit(
    shape: &occt::Shape,
    face: u32,
    slide_on_v: Option<bool>,
) -> Result<SwitchFit, String> {
    // ponytail: fixed 0.5 mm and 1 mm; a lever stepping out more than that from one face to the next, or a housing
    // hardly wider than the lever, is misread: a calliper and the fields put it right.
    const MARGIN: f64 = 0.5;
    const TIP: f64 = 1.0;
    let kernel = |e: occt::Exception| e.what().to_owned();
    let start = crate::align::face_frame(shape, face)
        .map_err(|_| "Click the flat end of the switch's lever.".to_string())?;
    let from = start.center;
    let span = |piece: &occt::Shape, axis: V| {
        crate::align::projected_bounds(piece, axis, from).map_err(|e| e.message)
    };
    let unit = |v: V| crate::vector::unit(v).map_err(|e| e.message);
    let clicked =
        occt::plane_frame(&*occt::sub_face(shape, face).map_err(kernel)?).map_err(kernel)?;
    let mut facing = scale(start.normal, clicked.area);
    let mut ends = std::collections::HashSet::from([face]);
    let mut end = vec![face];
    let mut queue = vec![face];
    while let Some(at) = queue.pop() {
        for next in occt::neighbour_faces(shape, at).map_err(kernel)? {
            if ends.len() > 200 || !ends.insert(next) {
                continue;
            }
            let piece = occt::sub_face(shape, next).map_err(kernel)?;
            let plane = occt::plane_frame(&piece).map_err(kernel)?;
            if !plane.planar || dot(plane.normal, start.normal) < 0.25 {
                continue;
            }
            let (low, high) = span(&piece, start.normal)?;
            if low < -2.0 || high > 2.0 {
                continue;
            }
            facing = std::array::from_fn(|i| facing[i] + plane.normal[i] * plane.area);
            queue.push(next);
            end.push(next);
        }
    }
    let pointing = unit(facing)?;
    let side_u = unit(crate::vector::perpendicular(pointing).map_err(|e| e.message)?)?;
    let side_v = cross(pointing, side_u);
    struct Part {
        index: u32,
        piece: occt::UniquePtr<occt::Shape>,
        /// Its extent along the clicked face's two sides.
        across: [(f64, f64); 2],
    }
    let read = |index: u32| -> Result<Part, String> {
        let piece = occt::sub_face(shape, index).map_err(kernel)?;
        let across = [span(&piece, side_u)?, span(&piece, side_v)?];
        Ok(Part {
            index,
            piece,
            across,
        })
    };
    let tangled = || {
        "The lever can't be told from the part round it. Click the end of the lever.".to_string()
    };
    // Followed from the whole end, so ridges wider than `MARGIN` don't stop it.
    let mut lever = end
        .iter()
        .map(|&index| read(index))
        .collect::<Result<Vec<_>, _>>()?;
    let mut outline = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for part in &lever {
        let [(u0, u1), (v0, v1)] = part.across;
        outline = [
            outline[0].min(u0),
            outline[1].min(v0),
            outline[2].max(u1),
            outline[3].max(v1),
        ];
    }
    let mut seen: std::collections::HashSet<u32> = end.iter().copied().collect();
    let mut met: Vec<Part> = Vec::new();
    let mut fresh = end;
    loop {
        for at in std::mem::take(&mut fresh) {
            for next in occt::neighbour_faces(shape, at).map_err(kernel)? {
                if seen.insert(next) {
                    met.push(read(next)?);
                }
            }
        }
        if seen.len() > 400 || outline[2] - outline[0] > 30.0 || outline[3] - outline[1] > 30.0 {
            return Err(tangled());
        }
        let within = |part: &Part| {
            let [(u0, u1), (v0, v1)] = part.across;
            u0 >= outline[0] - MARGIN
                && u1 <= outline[2] + MARGIN
                && v0 >= outline[1] - MARGIN
                && v1 <= outline[3] + MARGIN
        };
        let Some(at) = met.iter().position(within) else {
            break;
        };
        let part = met.swap_remove(at);
        let [(u0, u1), (v0, v1)] = part.across;
        outline = [
            outline[0].min(u0),
            outline[1].min(v0),
            outline[2].max(u1),
            outline[3].max(v1),
        ];
        fresh.push(part.index);
        lever.push(part);
    }
    // Its way: across its two largest flat sides (faces turned well away from the clicked one, and from each other).
    let planes: Vec<(V, f64)> = lever
        .iter()
        .filter_map(|part| {
            occt::plane_frame(&part.piece)
                .ok()
                .filter(|p| p.planar)
                .map(|p| (p.normal, p.area))
        })
        .collect();
    let side = |besides: Option<V>| {
        planes
            .iter()
            .filter(|(n, _)| {
                dot(*n, pointing).abs() < 0.7 && besides.is_none_or(|b| dot(*n, b).abs() < 0.2)
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(n, _)| *n)
    };
    let (axis, u) = match side(None).and_then(|first| Some((first, side(Some(first))?))) {
        Some((first, second)) => {
            let way = unit(cross(first, second))?;
            let axis = if dot(way, pointing) < 0.0 {
                scale(way, -1.0)
            } else {
                way
            };
            (axis, unit(sub(first, scale(axis, dot(first, axis))))?)
        }
        None => (pointing, side_u),
    };
    let v = cross(axis, u);
    let spans = lever
        .iter()
        .map(|part| {
            Ok([
                span(&part.piece, axis)?,
                span(&part.piece, u)?,
                span(&part.piece, v)?,
            ])
        })
        .collect::<Result<Vec<_>, String>>()?;
    let tip = spans
        .iter()
        .map(|s| s[0].1)
        .fold(f64::NEG_INFINITY, f64::max);
    let mut cut = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    let mut reach = f64::INFINITY;
    for [(_, out), (u0, u1), (v0, v1)] in &spans {
        if tip - out < TIP {
            cut = [
                cut[0].min(*u0),
                cut[1].min(*v0),
                cut[2].max(*u1),
                cut[3].max(*v1),
            ];
        } else {
            reach = reach.min(tip - out);
        }
    }
    for part in &met {
        reach = reach.min((tip - span(&part.piece, axis)?.1).max(0.0));
    }
    // A lever on its own, with nothing round it: all of it.
    if !reach.is_finite() {
        reach = tip - spans.iter().map(|s| s[0].0).fold(f64::INFINITY, f64::min);
    }
    if reach < 1.0 {
        return Err(
            "That face doesn't stand out of the part. Click the end of the switch's lever.".into(),
        );
    }
    let slide_on_v = slide_on_v.unwrap_or(v[2].abs() + 1e-6 < u[2].abs());
    let size = [cut[2] - cut[0], cut[3] - cut[1]];
    let (slide, lever) = if slide_on_v {
        (v, [size[1], size[0]])
    } else {
        (u, size)
    };
    // Along the world axis it is nearest, forwards: the same whichever facet was clicked, and no turn at all for a
    // lever pointing up and sliding along X.
    let nearest = (0..3)
        .max_by(|&a, &b| slide[a].abs().total_cmp(&slide[b].abs()))
        .unwrap_or(0);
    let slide = if slide[nearest] < 0.0 {
        scale(slide, -1.0)
    } else {
        slide
    };
    let middle = std::array::from_fn(|i| {
        from[i] + axis[i] * tip + u[i] * (cut[0] + cut[2]) / 2.0 + v[i] * (cut[1] + cut[3]) / 2.0
    });
    let (turn_axis, angle) = turn_to(slide, cross(axis, slide), axis);
    Ok(SwitchFit {
        lever,
        reach,
        end: middle,
        normal: axis,
        slide,
        slide_on_v,
        axis: turn_axis,
        angle,
    })
}

/// The one turn, as an axis and degrees, that takes X, Y and Z to `x`, `y` and `z` (a right-handed frame).
fn turn_to(x: V, y: V, z: V) -> (V, f64) {
    // The rotation's columns are x, y and z: entry (row, column).
    let m = |row: usize, column: usize| [x, y, z][column][row];
    let cosine = ((m(0, 0) + m(1, 1) + m(2, 2) - 1.0) / 2.0).clamp(-1.0, 1.0);
    let angle = cosine.acos();
    if angle < 1e-9 {
        return ([0.0, 0.0, 1.0], 0.0);
    }
    let axis = if std::f64::consts::PI - angle < 1e-6 {
        // A half turn: the axis from the diagonal, its signs from the largest part.
        let k = (0..3)
            .max_by(|&a, &b| m(a, a).total_cmp(&m(b, b)))
            .unwrap_or(0);
        let big = ((m(k, k) + 1.0) / 2.0).max(0.0).sqrt();
        std::array::from_fn(|i| {
            if i == k {
                big
            } else {
                (m(i, k) + m(k, i)) / 4.0 / big
            }
        })
    } else {
        let sine = 2.0 * angle.sin();
        [
            (m(2, 1) - m(1, 2)) / sine,
            (m(0, 2) - m(2, 0)) / sine,
            (m(1, 0) - m(0, 1)) / sine,
        ]
    };
    (axis, angle.to_degrees())
}

/// A hood round a slide switch's lever, screwed to the panel by two tabs: open at the front for a fingertip, so the
/// switch is moved on purpose rather than knocked.
pub(crate) fn guard(ctx: &Context<'_>) -> Result<Shape, StepError> {
    let length = |key, default| ctx.value(key, default, Dimension::Length);
    let opening_width = length("opening_width", 8.0)?;
    let opening_depth = length("opening_depth", 6.0)?;
    let height = length("height", 5.5)?;
    let wall = length("wall", 1.6)?;
    let tab = length("tab_length", 6.0)?;
    let tab_thickness = length("tab_thickness", 2.0)?;
    let hole = length("hole_diameter", 2.7)?;
    positive(&[
        (opening_width, "opening width"),
        (opening_depth, "opening depth"),
        (height, "height"),
        (wall, "wall"),
        (tab_thickness, "tab thickness"),
    ])?;
    if wall < 0.8 {
        return Err(failed("Use a wall of at least 0.8 mm, two printed lines."));
    }
    if tab < 0.0 || hole < 0.0 {
        return Err(failed("The tab length and hole size cannot be negative."));
    }
    if tab > 0.0 && hole > 0.0 && hole + 1.6 > tab.min(opening_depth + 2.0 * wall) {
        return Err(failed(format!(
            "A {hole:.2} mm hole needs a tab at least {:.2} mm long and wide.",
            hole + 1.6
        )));
    }
    let (outer_w, outer_d) = (opening_width / 2.0 + wall, opening_depth / 2.0 + wall);
    let hood = cuboid([-outer_w, -outer_d, 0.0], [outer_w, outer_d, height])?;
    let hollow = cuboid(
        [-opening_width / 2.0, -opening_depth / 2.0, -1.0],
        [opening_width / 2.0, opening_depth / 2.0, height + 1.0],
    )?;
    let hood = cut(&hood, &[hollow])?;
    if tab <= 0.0 {
        return placed(ctx, &hood);
    }
    let tabs = [-1.0, 1.0]
        .iter()
        .map(|side: &f64| {
            let (near, far) = (side * outer_w, side * (outer_w + tab));
            cuboid(
                [near.min(far), -outer_d, 0.0],
                [near.max(far), outer_d, tab_thickness],
            )
        })
        .collect::<Result<Vec<_>, _>>()?;
    let hood = join(&hood, &tabs)?;
    if hole <= 0.0 {
        return placed(ctx, &hood);
    }
    let holes = [-1.0, 1.0]
        .iter()
        .map(|side: &f64| {
            occt::make_cylinder_on(
                &[side * (outer_w + tab / 2.0), 0.0, -1.0],
                &[0.0, 0.0, 1.0],
                hole / 2.0,
                tab_thickness + 2.0,
            )
            .map_err(kernel)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let guard = cut(&hood, &holes)?;
    placed(ctx, &guard)
}
