//! A part made to fit another where a face of it was clicked: a lid or cap over it, a base under it, or a plug in it.
//! Each is drawn from that face's own outline, so it follows the part it fits when that changes size.
use crate::evaluate::Dimension::Length;
use crate::rebuild::{Context, StepError, failed, kernel};
use occt::{Shape, UniquePtr};
use serde_json::Value;

fn text(error: occt::Exception) -> String {
    error.what().to_owned()
}

/// How far the walls round a flat face stand out of it, all the way round: the depth of a pocket whose floor it is.
fn pocket_depth(shape: &Shape, face: u32) -> Result<f64, String> {
    let picked = occt::sub_face(shape, face).map_err(text)?;
    let floor = occt::plane_frame(&picked).map_err(text)?;
    let mut depth = f64::INFINITY;
    for wall in occt::neighbour_faces(shape, face).map_err(text)? {
        let wall = occt::sub_face(shape, wall).map_err(text)?;
        let (_, high) = crate::align::projected_bounds(&wall, floor.normal, floor.center)
            .map_err(|error| error.message)?;
        depth = depth.min(high);
    }
    Ok(if depth.is_finite() && depth > 0.05 {
        depth
    } else {
        0.0
    })
}

/// What could be made to fit the face, the likeliest first: none for a face nothing here fits.
pub fn kinds(shape: &Shape, face: u32) -> Result<Vec<&'static str>, String> {
    let picked = occt::sub_face(shape, face).map_err(text)?;
    let round = occt::cylinder_data(&picked).map_err(text)?;
    if round.cylindrical {
        return Ok(if round.internal {
            vec!["plug"]
        } else {
            Vec::new()
        });
    }
    let plane = occt::plane_frame(&picked).map_err(text)?;
    if !plane.planar {
        return Ok(Vec::new());
    }
    if pocket_depth(shape, face)? > 0.0 {
        return Ok(vec!["plug"]);
    }
    let areas = occt::outline_areas(shape, face).map_err(text)?;
    let opening = areas.get(1).copied().unwrap_or(0.0);
    let under = plane.normal[2] < -0.9;
    Ok(match (under, opening) {
        // A rim: the opening is most of what is inside it.
        (false, opening) if opening > areas[0] * 0.2 => vec!["lid", "cap", "plug", "base"],
        (true, opening) if opening > areas[0] * 0.2 => vec!["base", "lid", "cap", "plug"],
        (false, 0.0) => vec!["cap", "base"],
        (true, 0.0) => vec!["base", "cap"],
        (false, _) => vec!["cap", "base", "plug", "lid"],
        (true, _) => vec!["base", "cap", "plug", "lid"],
    })
}

fn cut(target: UniquePtr<Shape>, tool: UniquePtr<Shape>) -> Result<UniquePtr<Shape>, StepError> {
    let mut tools = occt::shapes_new();
    occt::shapes_push(tools.pin_mut(), &tool);
    occt::combine(1, &target, &tools, 0.0).map_err(kernel)
}

pub(crate) fn build(ctx: &Context) -> Result<UniquePtr<Shape>, StepError> {
    let (body, face) = ctx.face("face")?;
    let kind = ctx.input("style").and_then(Value::as_str).unwrap_or("lid");
    let thickness = ctx.value("thickness", 2.0, Length)?;
    let depth = ctx.value("depth", 5.0, Length)?;
    let wall = ctx.value("wall", 2.0, Length)?;
    // A fit's clearance is across both sides, as measured on the test print.
    let gap = crate::clip::fit_clearance(ctx, "sliding")? / 2.0;
    for (value, name) in [(thickness, "thickness"), (depth, "depth"), (wall, "wall")] {
        if value.is_nan() || value < 0.0 || (value == 0.0 && (kind != "plug" || name == "depth")) {
            return Err(failed(format!("The {name} must be more than zero.")));
        }
    }
    if gap < 0.0 && kind != "plug" {
        return Err(failed("The clearance can't be less than zero here."));
    }
    let prism = |ring: u32, grow: f64, from: f64, to: f64| {
        occt::outline_prism(&body, face, ring, grow, from, to).map_err(kernel)
    };
    let picked = occt::sub_face(&body, face).map_err(kernel)?;
    let round = occt::cylinder_data(&picked).map_err(kernel)?;
    let made = match kind {
        "lid" => {
            straight(
                &body,
                prism(1, 0.0, -depth, 0.0)?,
                prism(1, 0.2, -depth, 0.0)?,
                true,
            )?;
            let cover = prism(0, 0.0, 0.0, thickness)?;
            let mut lip = prism(1, -gap, -depth, 0.0)?;
            // Hollow, unless the opening is too small for a wall all round.
            if let Ok(inside) = prism(1, -(gap + wall), -depth, 0.0) {
                lip = cut(lip, inside)?;
            }
            occt::fuse(&cover, &lip).map_err(kernel)?
        }
        "cap" | "base" => {
            straight(
                &body,
                prism(0, -0.2, -depth, 0.0)?,
                prism(0, 0.0, -depth, 0.0)?,
                false,
            )?;
            cut(
                prism(0, gap + wall, -depth, thickness)?,
                prism(0, gap, -depth, 0.0)?,
            )?
        }
        _ if round.cylindrical => hole_plug(&body, &round, gap, thickness, depth, wall)?,
        _ => {
            let floor = pocket_depth(&body, face).map_err(failed)?;
            // A pocket is filled from its floor to its rim; an opening down from the face clicked.
            let (ring, low, high) = if floor > 0.0 {
                (0, 0.0, floor)
            } else {
                (1, -depth, 0.0)
            };
            let plug = prism(ring, -gap, low, high)?;
            if thickness > 0.0 {
                let flange = prism(ring, wall, high, high + thickness)?;
                occt::fuse(&plug, &flange).map_err(kernel)?
            } else {
                plug
            }
        }
    };
    let made = occt::unify(&made).map_err(kernel)?;
    if !occt::is_valid(&made).map_err(kernel)? || occt::solid_count(&made) != 1 {
        return Err(failed(
            "These sizes don't make one solid part. Try a smaller depth or wall.",
        ));
    }
    let shared = occt::common_volume(&made, &body).map_err(kernel)?;
    if gap >= 0.0 && shared > 1e-3 {
        return Err(failed(match kind {
            "lid" | "plug" => "Something inside the opening is in its way. Use a smaller depth.",
            _ => "Something on the part's sides is in its way. Use a smaller depth.",
        }));
    }
    // A preview's look at the two pulled apart; never saved.
    if ctx.input("apart").is_some() {
        let out = if round.cylindrical {
            plug_end(&body, &round, thickness, wall)?.1
        } else {
            occt::plane_frame(&picked).map_err(kernel)?.normal
        };
        let away = depth + thickness + 5.0;
        let by: [f64; 3] = std::array::from_fn(|i| out[i] * away);
        return occt::transform_shape(&made, &occt::trsf_translation(&by), true).map_err(kernel);
    }
    Ok(made)
}

/// Whether the part's sides run straight over the depth the new part grips: the ring between `inner` and `outer`
/// has to be all material, and for an opening what is inside `inner` has to be clear.
fn straight(
    body: &Shape,
    inner: UniquePtr<Shape>,
    outer: UniquePtr<Shape>,
    opening: bool,
) -> Result<(), StepError> {
    let shared = |shape: &Shape| occt::common_volume(shape, body).map_err(kernel);
    let ring = occt::volume(&outer) - occt::volume(&inner);
    let (inside, all) = (shared(&inner)?, shared(&outer)?);
    let clear = !opening || inside < 1e-3;
    if clear && (all - inside) > ring * 0.98 {
        return Ok(());
    }
    Err(failed(if opening {
        "The opening's walls aren't straight, or thick enough, that far down. Use a smaller depth."
    } else {
        "The part's sides aren't straight that far down. Use a smaller depth."
    }))
}

/// The end of a round hole its plug goes in, and the way out of it: one a flange fits over, the upper one if both do.
fn plug_end(
    body: &Shape,
    hole: &occt::CylinderData,
    thickness: f64,
    wall: f64,
) -> Result<([f64; 3], [f64; 3]), StepError> {
    let far = std::array::from_fn(|i| hole.origin[i] + hole.direction[i] * hole.length);
    let mut ends = vec![
        (far, hole.direction),
        (hole.origin, hole.direction.map(|v| -v)),
    ];
    ends.sort_by(|a, b| b.1[2].total_cmp(&a.1[2]));
    for (mouth, out) in ends {
        let over = occt::make_cylinder_on(
            &mouth,
            &out,
            hole.radius + wall.max(0.5),
            thickness.max(1.0),
        )
        .map_err(kernel)?;
        if occt::common_volume(&over, body).map_err(kernel)? < 1e-3 {
            return Ok((mouth, out));
        }
    }
    Err(failed(
        "Neither end of that hole is open for a plug this wide. Use a smaller wall.",
    ))
}

/// A plug for a round hole: from its open end down, with a flange over it if it has a thickness.
fn hole_plug(
    body: &Shape,
    hole: &occt::CylinderData,
    gap: f64,
    thickness: f64,
    depth: f64,
    wall: f64,
) -> Result<UniquePtr<Shape>, StepError> {
    if hole.radius <= gap + 0.2 {
        return Err(failed("That hole is too small for a plug."));
    }
    let (mouth, out) = plug_end(body, hole, thickness, wall)?;
    let plug = occt::make_cylinder_on(
        &mouth,
        &out.map(|v| -v),
        hole.radius - gap,
        depth.min(hole.length),
    )
    .map_err(kernel)?;
    if thickness <= 0.0 {
        return Ok(plug);
    }
    let flange =
        occt::make_cylinder_on(&mouth, &out, hole.radius + wall, thickness).map_err(kernel)?;
    occt::fuse(&plug, &flange).map_err(kernel)
}
