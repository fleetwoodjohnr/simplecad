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
use std::f64::consts::PI;
use std::rc::Rc;

fn kernel(error: occt::Exception) -> StepError {
    failed(error.what())
}

type Solid = occt::UniquePtr<occt::Shape>;

fn cut(body: &occt::Shape, tools: &[Solid]) -> Result<Solid, StepError> {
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

fn cuboid(low: [f64; 3], high: [f64; 3]) -> Result<Solid, StepError> {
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
