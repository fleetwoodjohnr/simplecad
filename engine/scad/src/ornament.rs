//! Decorative solids. Bound the number of spline panels before allocating any geometry.
use crate::evaluate::Dimension;
use crate::rebuild::{Context, StepError, failed, kernel};
use occt::Ornament;

pub(crate) fn build(
    kind: &str,
    ctx: &Context<'_>,
) -> Result<occt::UniquePtr<occt::Shape>, StepError> {
    let length = |key: &str, default: f64, min: f64, max: f64| {
        let value = ctx.value(key, default, Dimension::Length)?;
        if !(min..=max).contains(&value) {
            return Err(failed(format!(
                "Use a {} between {min:.2} and {max:.2} mm.",
                key.replace('_', " ")
            )));
        }
        Ok(value)
    };
    let mut s = Ornament::default();
    let mut angle = 0.0;
    match kind {
        "ornate_frame" => {
            // A 3 mm lip hides the edges. The pocket adds 0.25 mm clearance per side.
            s.width = length("photo_width", 101.6, 30., 1200.)? - 6.;
            s.length = length("photo_height", 152.4, 30., 1200.)? - 6.;
            s.border = length("border", 32., 12., 120.)?;
            s.thickness = length("thickness", 10., 2.5, 80.)?;
            s.recess = length("recess", 6., 1., s.thickness - 1.5)?;
            s.relief = length("relief", 5., 0.5, s.border * 0.5)?;
            let count = |side: f64| (side / (1.3 * s.border)).round().max(1.) as u32;
            s.repeats = count(s.length);
            s.across = count(s.width);
            if s.repeats + s.across > 32 {
                return Err(failed(
                    "Use a wider border for this photo to reduce the number of ornaments.",
                ));
            }
        }
        "scroll_corner" | "floral_corner" => {
            s.length = length("size", 100., 35., 600.)?;
            s.thickness = length("thickness", 2., 0.8, 40.)?;
            s.relief = length("relief", 6., 0.5, s.length * 0.15)?;
            angle = match ctx
                .input("corner")
                .map(|value| value.as_str().unwrap_or_default())
                .unwrap_or("top_left")
            {
                "top_left" => 0.,
                "top_right" => -90.,
                "bottom_right" => 180.,
                "bottom_left" => 90.,
                _ => return Err(failed("Choose one of the four corners.")),
            };
        }
        "ornate_molding" => {
            s.length = length("length", 160., 10., 3000.)?;
            s.width = length("width", 32., 10., 150.)?;
            s.thickness = length("thickness", 5., 1., 80.)?;
            s.relief = length("relief", 5., 0.5, s.width * 0.5)?;
            let spacing = length("spacing", 24., 5., 500.)?;
            s.repeats = (s.length / spacing).round().max(1.) as u32;
            if s.repeats > 64 {
                return Err(failed("Increase spacing to fit at most 64 repeats."));
            }
        }
        "ionic_pillar" | "ornate_pillar" => {
            s.diameter = length("diameter", 20., 8., 300.)?;
            s.length = length("height", 150., 2.5 * s.diameter, 3000.)?;
            s.width = length("base_width", 30., 1.2 * s.diameter, 4. * s.diameter)?;
            let flutes = ctx.value("flutes", 20., Dimension::Scalar)?;
            if !(8.0..=32.).contains(&flutes) || flutes.fract() != 0. {
                return Err(failed("Use a whole number of flutes from 8 to 32."));
            }
            s.repeats = flutes as u32;
            if kind == "ornate_pillar" {
                s.foot = length("foot_diameter", 46., s.width, 2000.)?;
                s.relief = length("relief", 0.8, 0.2, s.diameter * 0.12)?;
            }
        }
        _ => return Err(failed("Unknown ornament.")),
    }
    let part = occt::ornament(kind, &s).map_err(kernel)?;
    if angle == 0. {
        return Ok(part);
    }
    occt::place(&part, &[0., 0., 0., 0., 0., angle]).map_err(kernel)
}
