//! Solid text on a referenced planar face, using the same outlines and placements as 0.4.4.

use crate::evaluate::Dimension;
use crate::rebuild::{Context, Shape, StepError, failed};
use occt::{PlaneFrame, TextCharacter, TextFont, TextResult, TextSpec};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::OnceLock;

const SANS: &[(&str, &str)] = &[
    ("LiberationSans-Regular.ttf", "Liberation Sans"),
    ("OpenSans-Regular.ttf", "Open Sans"),
    ("NotoSans-Regular.ttf", "Noto Sans"),
    ("AdwaitaSans-Regular.ttf", "Adwaita Sans"),
    ("arial.ttf", "Arial"),
];
const SERIF: &[(&str, &str)] = &[
    ("LiberationSerif-Regular.ttf", "Liberation Serif"),
    ("NotoSerif-Regular.ttf", "Noto Serif"),
    ("DejaVuSerif.ttf", "DejaVu Serif"),
    ("times.ttf", "Times New Roman"),
    ("Times New Roman.ttf", "Times New Roman"),
];
const MONO: &[(&str, &str)] = &[
    ("LiberationMono-Regular.ttf", "Liberation Mono"),
    ("AdwaitaMono-Regular.ttf", "Adwaita Mono"),
    ("SourceCodePro-Regular.otf", "Source Code Pro"),
    ("DejaVuSansMono.ttf", "DejaVu Sans Mono"),
    ("consola.ttf", "Consolas"),
    ("cour.ttf", "Courier New"),
    ("Courier New.ttf", "Courier New"),
];

fn collect_fonts(root: &Path, depth: u8, found: &mut Vec<PathBuf>) {
    let Ok(entries) = root.read_dir() else { return };
    let mut paths: Vec<_> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort_unstable();
    for path in paths {
        if path.is_file() {
            found.push(path);
        } else if depth > 0 && path.is_dir() {
            collect_fonts(&path, depth - 1, found);
        }
    }
}

fn fonts(names: &[(&str, &str)]) -> Vec<TextFont> {
    static SYSTEM_FONTS: OnceLock<Vec<PathBuf>> = OnceLock::new();
    let files = SYSTEM_FONTS.get_or_init(|| {
        let mut roots: Vec<PathBuf> = match std::env::consts::OS {
            "windows" => vec![
                PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| r"C:\Windows".into()))
                    .join("Fonts"),
            ],
            "macos" => vec!["/System/Library/Fonts".into(), "/Library/Fonts".into()],
            _ => vec!["/usr/share/fonts".into(), "/usr/local/share/fonts".into()],
        };
        if let Some(home) = std::env::home_dir() {
            if cfg!(target_os = "macos") {
                roots.push(home.join("Library/Fonts"));
            } else if cfg!(target_os = "linux") {
                roots.push(home.join(".local/share/fonts"));
            }
        }
        let mut found = Vec::new();
        for root in roots {
            collect_fonts(&root, 3, &mut found);
        }
        found
    });
    names
        .iter()
        .flat_map(|(filename, name)| {
            files
                .iter()
                .filter(move |path| {
                    path.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|file| file.eq_ignore_ascii_case(filename))
                })
                .filter_map(move |path| {
                    Some(TextFont {
                        path: path.to_str()?.to_owned(),
                        name: (*name).to_owned(),
                    })
                })
        })
        .collect()
}

fn characters(text: &str) -> Result<Vec<TextCharacter>, StepError> {
    if text.contains(['\n', '\r', '\0']) {
        return Err(failed("Text must be a single line."));
    }
    let characters: Vec<_> = text
        .chars()
        .map(|character| TextCharacter {
            code: u32::from(character),
            space: character.is_whitespace() || matches!(character, '\u{1c}'..='\u{1f}'),
        })
        .collect();
    if characters.iter().all(|character| character.space) {
        return Err(failed("Enter some text before creating it."));
    }
    Ok(characters)
}

fn family_fonts(family: &str) -> Result<Vec<TextFont>, StepError> {
    match family {
        "sans-serif" => Ok(fonts(SANS)),
        "serif" => Ok(fonts(SERIF)),
        "monospace" => Ok(fonts(MONO)),
        _ => Err(failed(format!(
            "'{family}' is not an available text family."
        ))),
    }
}

/// What a preview needs to move, turn and size the text by hand: its place on the face, and the flat letters
/// themselves, so they can follow the pointer before the exact shape is built again.
fn placing_note(
    face: &occt::Shape,
    frame: &PlaneFrame,
    text: &str,
    family: &str,
    settings: &TextSpec,
) -> Result<serde_json::Value, StepError> {
    let kernel = |error: occt::Exception| failed(error.what());
    let axes = occt::text_axes(frame);
    let (x, y) = ([axes[0], axes[1], axes[2]], [axes[3], axes[4], axes[5]]);
    let letters = occt::text_letters(
        &characters(text)?,
        &family_fonts(family)?,
        family,
        settings.height,
    )
    .map_err(kernel)?;
    let mesh = occt::mesh(&letters.shape, 0.02 * settings.height, 0.5).map_err(kernel)?;
    let points: Vec<[f64; 2]> = mesh
        .positions
        .as_chunks::<3>()
        .0
        .iter()
        .map(|at| [f64::from(at[0]), f64::from(at[1])])
        .collect();
    // Old text turns about its first letter's foot, so its middle swings round.
    let pivot = if settings.about_middle {
        [0.0, 0.0]
    } else {
        letters.middle
    };
    let (sin, cos) = settings.rotation.to_radians().sin_cos();
    let place = |[u, v]: [f64; 2]| {
        let (u, v) = (u + pivot[0], v + pivot[1]);
        let on = [
            u * cos - v * sin - pivot[0] + settings.offset_x,
            u * sin + v * cos - pivot[1] + settings.offset_y,
        ];
        std::array::from_fn(|i| frame.center[i] + x[i] * on[0] + y[i] * on[1])
    };
    // ponytail: up to 240 points of the letters' outlines are looked at; a sliver between two could be missed.
    let step = points.len().div_ceil(240).max(1);
    let over = points
        .iter()
        .step_by(step)
        .any(|&at| !crate::hole_places::on_face(face, place(at)));
    let along = |axis| crate::align::projected_bounds(face, axis, frame.center);
    let ((left, right), (bottom, top)) = (along(x)?, along(y)?);
    Ok(serde_json::json!({ "text": {
        "origin": frame.center, "u": x, "v": y, "normal": frame.normal,
        "extent": [left, bottom, right, top], "offset": [settings.offset_x, settings.offset_y],
        "rotation": settings.rotation, "height": settings.height, "pivot": pivot,
        "points": points, "indices": mesh.indices, "over": over } }))
}

fn text_geometry(
    body: &occt::Shape,
    face: PlaneFrame,
    text: &str,
    family: &str,
    mode: &str,
    settings: &TextSpec,
) -> Result<TextResult, StepError> {
    if !face.planar {
        return Err(failed(
            "Text can only be placed on a flat face. Select one planar face.",
        ));
    }
    let characters = characters(text)?;
    let fonts = family_fonts(family)?;
    if !matches!(mode, "raised" | "engraved") {
        return Err(failed(format!("'{mode}' is not a text operation.")));
    }
    if settings.height <= 0.0 {
        return Err(failed("Text height must be greater than zero."));
    }
    if settings.depth <= 0.0 {
        return Err(failed("Text depth must be greater than zero."));
    }
    occt::face_text(body, &face, &characters, &fonts, family, settings)
        .map_err(|error| failed(error.what()))
}

pub(crate) fn build(ctx: &Context<'_>) -> Result<Shape, StepError> {
    let string = |key, default| ctx.input(key).and_then(Value::as_str).unwrap_or(default);
    let body = ctx.shape("body")?;
    let (owner, index) = ctx.face("face")?;
    let kernel = |error: occt::Exception| failed(error.what());
    let face = occt::sub_face(&owner, index).map_err(kernel)?;
    let frame = occt::plane_frame(&face).map_err(kernel)?;
    let text = string("text", "");
    let family = string("font_family", "sans-serif");
    let mode = string("mode", "raised");
    let length = |key, default| ctx.value(key, default, Dimension::Length);
    let settings = TextSpec {
        height: length("text_height", 8.0)?,
        depth: length("depth", 1.0)?,
        offset_x: length("offset_x", 0.0)?,
        offset_y: length("offset_y", 0.0)?,
        rotation: ctx.value("rotation", 0.0, Dimension::Angle)?,
        raised: mode == "raised",
        about_middle: string("pivot", "") == "middle",
    };
    if crate::align::truthy(ctx.input("spots")) && frame.planar && settings.height > 0.0 {
        ctx.set_note(placing_note(&face, &frame, text, family, &settings)?);
    }
    let result = text_geometry(&body, frame, text, family, mode, &settings)?;
    let action = if settings.raised {
        "Raised"
    } else {
        "Engraved"
    };
    ctx.set_message(format!("{action} {text:?} in {}", result.font));
    Ok(Rc::new(result.shape))
}

/// Sans-serif `text` on the plane `face` of `body`, `raised` or engraved, centred `offset` along the plane from its centre.
pub(crate) fn label(
    body: &occt::Shape,
    face: &PlaneFrame,
    text: &str,
    height: f64,
    depth: f64,
    offset: [f64; 2],
    raised: bool,
) -> Result<occt::UniquePtr<occt::Shape>, String> {
    let settings = TextSpec {
        height,
        depth,
        offset_x: offset[0],
        offset_y: offset[1],
        rotation: 0.0,
        raised,
        about_middle: true,
    };
    occt::face_text(
        body,
        face,
        &characters(text).map_err(|error| error.message)?,
        &fonts(SANS),
        "sans-serif",
        &settings,
    )
    .map(|result| result.shape)
    .map_err(|error| error.what().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The middle of what raised text turned a quarter adds to a plate's top (at z 5).
    fn middle(about_middle: bool) -> [f64; 2] {
        let plate = occt::make_box(100.0, 100.0, 5.0).unwrap();
        let top = (0..6)
            .map(|index| occt::plane_frame(&occt::sub_face(&plate, index).unwrap()).unwrap())
            .find(|face| face.normal[2] > 0.9)
            .unwrap();
        let settings = TextSpec {
            height: 8.0,
            depth: 1.0,
            offset_x: 10.0,
            offset_y: -5.0,
            rotation: 90.0,
            raised: true,
            about_middle,
        };
        let made = text_geometry(&plate, top, "Atlas", "sans-serif", "raised", &settings)
            .map_err(|error| error.message)
            .unwrap();
        let mesh = occt::mesh(&made.shape, 0.1, 0.5).unwrap();
        let (mut low, mut high) = ([f64::MAX; 2], [f64::MIN; 2]);
        for at in mesh
            .positions
            .as_chunks::<3>()
            .0
            .iter()
            .filter(|at| at[2] > 5.5)
        {
            for axis in 0..2 {
                low[axis] = low[axis].min(f64::from(at[axis]));
                high[axis] = high[axis].max(f64::from(at[axis]));
            }
        }
        [(low[0] + high[0]) / 2.0, (low[1] + high[1]) / 2.0]
    }

    #[test]
    fn new_text_turns_about_its_middle_and_saved_text_as_it_did() {
        let [x, y] = middle(true);
        assert!(
            (x - 60.0).abs() < 0.05 && (y - 45.0).abs() < 0.05,
            "{x} {y}"
        );
        // Saved before 0.13: about its first letter's foot, so its middle swings away.
        let [x, y] = middle(false);
        assert!((x - 60.0).hypot(y - 45.0) > 5.0, "{x} {y}");
    }
}
