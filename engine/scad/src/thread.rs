//! Physical threads follow the v0.4.4 helical sweep, relief, and fit geometry.
pub(crate) mod fasteners;

use crate::evaluate::Dimension;
use crate::rebuild::{Context, Shape, StepError, failed, kernel};
use occt::{CylinderData, Shape as Solid, UniquePtr};
use serde_json::Value;
use std::f64::consts::PI;
use std::rc::Rc;
use std::sync::OnceLock;

const NUDGE: f64 = 0.001;
const ENVELOPE_MARGIN: f64 = 0.02;
/// Marks a thread step made by 0.7.0 or later. It is checked against the wall behind it, resizes without filling a
/// hollow, and stays one part. An unmarked step rebuilds as it was made.
pub(crate) const WALL_CHECK: &str = "wall_check";
/// The most of the minimum wall behind a thread that may be missing: a cross hole or a deep chamfer, not a thin wall.
const WALL_SHORTFALL: f64 = 0.05;
/// What to change when a thread can't be cut, naming only what that tool's panel has.
const REMEDY: &str = "Make the wall thicker (a larger Shell thickness), set a shallower Thread depth, or choose a finer pitch under Thread size.";
const MATCHED_REMEDY: &str =
    "Make the wall thicker (a larger Shell thickness): the size comes from the thread it matches.";
const PAIR_REMEDY: &str =
    "Make the wall thicker (a larger Shell thickness) or choose a finer pitch under Thread size.";
const DATA: [&str; 6] = [
    include_str!("../../../data/threads/printed.json"),
    include_str!("../../../data/threads/iso_metric.json"),
    include_str!("../../../data/threads/unc.json"),
    include_str!("../../../data/threads/unf.json"),
    include_str!("../../../data/threads/bsp.json"),
    include_str!("../../../data/threads/npt.json"),
];
pub(crate) const PRINTER: &str =
    include_str!("../../../data/printers/elegoo_centauri_carbon_2.json");

struct Size {
    name: String,
    diameter: f64,
    pitch: f64,
    angle: f64,
    taper: f64,
    preference: usize,
}

fn sizes() -> &'static [Size] {
    static SIZES: OnceLock<Vec<Size>> = OnceLock::new();
    SIZES.get_or_init(|| {
        let mut sizes = Vec::new();
        for (preference, source) in DATA.iter().enumerate() {
            let table: Value = serde_json::from_str(source).expect("embedded thread table");
            for row in table["sizes"].as_array().expect("thread sizes") {
                sizes.push(Size {
                    name: row["designation"]
                        .as_str()
                        .expect("thread designation")
                        .into(),
                    diameter: row["diameter"].as_f64().expect("thread diameter"),
                    pitch: row["pitch"].as_f64().expect("thread pitch"),
                    angle: table["angle"].as_f64().unwrap_or(60.0),
                    taper: table["taper"].as_f64().unwrap_or(0.0),
                    preference,
                });
            }
        }
        sizes
    })
}

fn specified_size(ctx: &Context<'_>) -> Option<&'static Size> {
    let name = ctx.input("designation")?.as_str()?;
    sizes()
        .iter()
        .find(|size| size.name.eq_ignore_ascii_case(name))
}

fn printer(limit: &str) -> f64 {
    static PROFILE: OnceLock<Value> = OnceLock::new();
    PROFILE.get_or_init(|| serde_json::from_str(PRINTER).expect("embedded printer profile"))[limit]
        .as_f64()
        .expect("printer limit")
}

/// The standard sizes within 2 mm of `diameter`, the closest first.
fn nearby(diameter: f64) -> Vec<&'static Size> {
    let rank = |size: &Size| (size.diameter - diameter).abs() + size.preference as f64 * 0.25;
    let mut found: Vec<_> = sizes()
        .iter()
        .filter(|size| (size.diameter - diameter).abs() <= 2.0)
        .collect();
    found.sort_by(|a, b| {
        rank(a)
            .total_cmp(&rank(b))
            .then(a.preference.cmp(&b.preference))
            .then(b.pitch.total_cmp(&a.pitch))
    });
    found
}

pub(crate) struct Thread {
    size: &'static Size,
    iso: bool,
    /// "Thread depth", when it isn't the size's own.
    custom_depth: Option<f64>,
    left_hand: bool,
    clearance: f64,
}

fn depth(pitch: f64, angle: f64, iso: bool) -> f64 {
    if iso {
        (17.0 / 24.0) * (pitch / (2.0 * (angle / 2.0).to_radians().tan()))
    } else {
        (pitch - pitch / 8.0 - pitch / 4.0) / 2.0 / 45_f64.to_radians().tan()
    }
}

fn clearance(value: Option<&Value>) -> Result<f64, StepError> {
    if let Some(value) = value.and_then(Value::as_f64) {
        return if value >= 0.0 {
            Ok(value)
        } else {
            Err(failed("Thread clearance cannot be negative."))
        };
    }
    let name = value.and_then(Value::as_str).unwrap_or("normal");
    crate::calibration::thread_clearance(name)
        .ok_or_else(|| failed(format!("Unknown thread-clearance preset: {name}")))
}

impl Thread {
    pub(crate) fn designation(&self) -> &str {
        &self.size.name
    }

    pub(crate) fn read(ctx: &Context, diameter: f64, internal: bool) -> Result<Self, StepError> {
        let size = specified_size(ctx)
            .or_else(|| nearby(diameter).first().copied())
            .ok_or_else(|| no_size(diameter))?;
        Self::with_size(ctx, size, internal)
    }

    fn tooth(&self, pitch: f64) -> f64 {
        self.custom_depth
            .unwrap_or_else(|| depth(pitch, self.size.angle, self.iso))
    }

    fn with_size(ctx: &Context, size: &'static Size, internal: bool) -> Result<Self, StepError> {
        let iso = ctx.input("form").and_then(Value::as_str) == Some("iso");
        let custom_depth = match ctx.input("tooth_depth") {
            None => None,
            Some(value) if value.as_str() == Some("") => None,
            Some(_) => Some(ctx.value("tooth_depth", 0.0, Dimension::Length)?),
        };
        let tooth = custom_depth.unwrap_or_else(|| depth(size.pitch, size.angle, iso));
        let overhang = 90.0 - (size.pitch * 5.0 / 16.0).atan2(tooth).to_degrees();
        let minimum = printer("min_feature_size");
        let limit = printer("max_overhang_angle");
        if tooth < minimum {
            return Err(failed(format!(
                "{}'s {tooth:.2} mm tooth is below this printer's {minimum:.2} mm feature limit. {}",
                size.name,
                if custom_depth.is_some() {
                    "Set a deeper Thread depth, or leave it blank."
                } else {
                    "Choose a coarser pitch or a larger thread."
                }
            )));
        }
        if overhang > limit + 0.5 {
            return Err(failed(format!(
                "Its {overhang:.0}° overhang is beyond this printer's {limit:.0}° support-free limit. {}",
                if custom_depth.is_some() {
                    "Set a shallower Thread depth, or leave it blank."
                } else {
                    "Choose the printed form or a coarser size."
                }
            )));
        }
        Ok(Self {
            size,
            iso,
            custom_depth,
            left_hand: ctx
                .input("left_hand")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            clearance: if internal {
                clearance(ctx.input("clearance"))?
            } else {
                0.0
            },
        })
    }

    pub(crate) fn bore_diameter(&self) -> f64 {
        self.size.diameter + self.clearance
    }

    fn bolt(&self, diameter: f64, length: f64, swell: f64) -> Result<UniquePtr<Solid>, StepError> {
        // Match the sweep dimensions used by the legacy thread-solid cache.
        let rounded = |value: f64| (value * 10_000.0).round_ties_even() / 10_000.0;
        let pitch = rounded(self.size.pitch);
        let major = rounded(diameter) / 2.0;
        let length = rounded(length);
        let swell = rounded(swell);
        let tooth = self.tooth(pitch);
        let minor = major - tooth;
        if minor <= 0.0 || minor - self.size.taper * length / 2.0 <= 0.0 {
            return Err(failed("This pitch is too coarse for that diameter."));
        }
        let core = occt::make_cylinder(minor, length).map_err(kernel)?;
        let core_volume = PI * minor.powi(2) * length;
        let crest = pitch / 16.0 + swell;
        let root = (pitch * 3.0 / 8.0 + swell).min(pitch / 2.0 - 1e-4);
        for overlap in [0.15, 0.5, 1.0] {
            let inner = minor - overlap * tooth;
            let profile = [inner, -root, major, -crest, major, crest, inner, root];
            let spiral = occt::sweep_thread_tooth(minor, pitch, length, self.left_hand, &profile)
                .map_err(kernel)?;
            let bolt = boolean(0, &core, &spiral)?;
            if occt::volume(&bolt) >= core_volume * 0.99 {
                return Ok(bolt);
            }
        }
        Err(failed(
            "The thread could not be built at this diameter and pitch. Try a coarser pitch or a larger diameter.",
        ))
    }

    fn apply(
        &self,
        body: &Solid,
        bore: CylinderData,
        origin: [f64; 3],
        length: f64,
    ) -> Result<Shape, StepError> {
        if length <= 0.0 {
            return Err(failed("A thread needs a positive length."));
        }
        let gap = if bore.internal {
            self.clearance + NUDGE
        } else {
            0.0
        };
        let diameter = self.size.diameter
            + if bore.internal {
                gap
            } else {
                2.0 * ENVELOPE_MARGIN
            };
        let radius = (diameter / 2.0).max(bore.radius) + ENVELOPE_MARGIN;
        let minor = diameter / 2.0 - self.tooth(self.size.pitch);
        let bolt = self.bolt(diameter, length, gap / 2.0)?;
        let envelope = occt::make_cylinder(radius, length).map_err(kernel)?;
        let max_groove =
            PI * length * (1.1 * (radius.powi(2) - minor.powi(2)) + 0.02 * radius.powi(2));
        let mut groove = [0.0, NUDGE, -NUDGE].into_iter().find_map(|delta| {
            let candidate = if delta == 0.0 { None } else { shift(&bolt, [0.0, 0.0, 1.0], delta).ok() };
            if delta != 0.0 && candidate.is_none() {
                return None;
            }
            let shape = boolean(1, &envelope, candidate.as_deref().unwrap_or(&bolt)).ok()?;
            (occt::volume(&shape) < max_groove).then_some(shape)
        }).ok_or_else(|| failed(format!(
            "The {} thread could not be cut cleanly at this size. Try a coarser size or a shorter threaded length.", self.size.name
        )))?;
        if self.size.taper != 0.0 {
            let end_radius = radius - self.size.taper * length / 2.0;
            let cone = occt::make_cone(
                radius + NUDGE + self.size.taper * NUDGE / 2.0,
                end_radius + NUDGE - self.size.taper * NUDGE / 2.0,
                length + 2.0 * NUDGE,
            )
            .map_err(kernel)?;
            let cone = shift(&cone, [0.0, 0.0, 1.0], -NUDGE)?;
            groove = boolean(2, &groove, &cone)?;
        }

        let placement = occt::trsf_axis_frame(&origin, &bore.direction).map_err(kernel)?;
        let lead = radius - minor;
        let relief = 1e-4 < lead && 2.0 * lead < length;
        if relief && bore.internal {
            for (z, bottom, top) in [(0.0, radius, minor), (length - lead, minor, radius)] {
                if let Ok(next) =
                    lead_cone(z, bottom, top, lead).and_then(|cone| boolean(1, &groove, &cone))
                {
                    groove = next;
                }
            }
        }
        let tool = occt::transform_shape(&groove, &placement, true).map_err(kernel)?;
        let mut shape = apply_tool(body, &tool, bore.internal, bore.direction).ok_or_else(|| {
            failed(format!("The {} thread could not be applied to this body. Try a coarser size or a shorter threaded length.", self.size.name))
        })?;
        if relief && !bore.internal {
            for (z, bottom, top) in [(0.0, minor, radius), (length - lead, radius, minor)] {
                if let Ok(next) = (|| {
                    let block = occt::make_cylinder(radius, lead).map_err(kernel)?;
                    let block = shift(&block, [0.0, 0.0, 1.0], z)?;
                    let keep = lead_cone(z, bottom, top, lead)?;
                    let ring = boolean(1, &block, &keep)?;
                    let ring = occt::transform_shape(&ring, &placement, true).map_err(kernel)?;
                    boolean(1, &shape, &ring)
                })() {
                    shape = next;
                }
            }
        }
        Ok(Rc::new(shape))
    }

    pub(crate) fn drill(
        &self,
        ctx: &Context,
        body: &Solid,
        spec: &occt::HoleCut,
    ) -> Result<Shape, StepError> {
        let mut bore = None;
        for index in 0..occt::faces(body).map_err(kernel)?.len() {
            let face = occt::sub_face(body, index as u32).map_err(kernel)?;
            let info = occt::cylinder_data(&face).map_err(kernel)?;
            if !info.internal
                || (info.radius * 2.0 - spec.diameter).abs() > 1e-6
                || dot(info.direction, spec.inward).abs() < 0.999
            {
                continue;
            }
            let offset = std::array::from_fn(|i| spec.position[i] - info.origin[i]);
            let along = dot(offset, info.direction);
            let distance: f64 = (0..3)
                .map(|i| (offset[i] - info.direction[i] * along).powi(2))
                .sum();
            if distance <= 1e-8 && bore.is_none_or(|best: CylinderData| info.length > best.length) {
                bore = Some(info);
            }
        }
        let bore = bore.ok_or_else(|| failed(
            "The hole was made, but its wall could not be measured, so no thread was added. Try a shorter blind hole or select another face."
        ))?;
        let length = thread_length(ctx, "thread_length", bore.length)?;
        self.apply(body, bore, thread_origin(ctx, bore, length), length)
    }
}

pub(crate) fn build(ctx: &Context, matching: bool) -> Result<Shape, StepError> {
    let mut target = Target::read(ctx)?;
    if matching {
        target.remedy = MATCHED_REMEDY;
    }
    let cut = target.cut(ctx, matching)?;
    if let Some(note) = &cut.note {
        ctx.set_message(note.clone());
    }
    if matching {
        let side = if target.face.internal {
            "internal"
        } else {
            "external"
        };
        ctx.set_message(format!(
            "{} {side} thread to match",
            cut.thread.designation()
        ));
    }
    let body = cut.resized.as_deref().unwrap_or(&target.body);
    let made = cut
        .thread
        .apply(body, cut.face, cut.origin, target.length)?;
    if target.checked {
        target.whole(&cut.thread, &made)?;
    }
    Ok(made)
}

/// The name of the size a Thread step cuts: for a step left on "Closest standard size", the one chosen for its face.
pub(crate) fn chosen(ctx: &Context) -> Result<&'static str, StepError> {
    Ok(&Target::read(ctx)?.cut(ctx, false)?.thread.size.name)
}

fn no_size(diameter: f64) -> StepError {
    failed(format!(
        "No standard thread matches ⌀{diameter:.2} mm. Change the diameter or choose a standard size."
    ))
}

/// The round face a thread goes on, and how much of it.
struct Target {
    body: Shape,
    face: CylinderData,
    length: f64,
    resize: bool,
    checked: bool,
    remedy: &'static str,
}

/// A thread that can be cut on its face: the size, where it starts, and the part resized to suit it first.
struct Cut {
    thread: Thread,
    face: CylinderData,
    origin: [f64; 3],
    resized: Option<UniquePtr<Solid>>,
    note: Option<String>,
}

impl Target {
    fn read(ctx: &Context) -> Result<Self, StepError> {
        let body = ctx.shape("body")?;
        let (source, index) = ctx.face("face")?;
        let face = occt::sub_face(&source, index).map_err(kernel)?;
        let face = occt::cylinder_data(&face).map_err(kernel)?;
        if !face.cylindrical {
            return Err(failed(
                "Threads go on round faces. Select the cylindrical face of a shaft or a hole.",
            ));
        }
        let flag = |name| ctx.input(name).and_then(Value::as_bool).unwrap_or(false);
        Ok(Self {
            body,
            face,
            length: thread_length(ctx, "length", face.length)?,
            resize: flag("resize"),
            checked: flag(WALL_CHECK),
            remedy: REMEDY,
        })
    }

    /// Refuses a thread that leaves the part in more pieces than it was.
    fn whole(&self, thread: &Thread, made: &Solid) -> Result<(), StepError> {
        let pieces = occt::solid_count(made);
        if pieces > occt::solid_count(&self.body) {
            return Err(failed(format!(
                "The {} thread would cut this part into {pieces} pieces. {}",
                thread.size.name, self.remedy
            )));
        }
        Ok(())
    }

    fn cut(&self, ctx: &Context, matching: bool) -> Result<Cut, StepError> {
        let internal = self.face.internal;
        if matching {
            let size = fasteners::matching_size(ctx)?;
            let thread = Thread::with_size(ctx, size, internal)?;
            return self.prepare(thread, self.face.origin);
        }
        self.pick(ctx, thread_origin(ctx, self.face, self.length))
    }

    /// The size for a thread starting at `origin`: the one chosen, or the closest.
    fn pick(&self, ctx: &Context, origin: [f64; 3]) -> Result<Cut, StepError> {
        let internal = self.face.internal;
        let diameter = self.face.radius * 2.0;
        if !self.checked || specified_size(ctx).is_some() {
            let thread = Thread::read(ctx, diameter, internal)?;
            let name = &thread.size.name;
            return self.prepare(thread, origin).map_err(|mut error| {
                // Name a size that does fit, when there is one.
                let fits = self.checked.then(|| {
                    nearby(diameter).into_iter().find(|size| {
                        &size.name != name
                            && Thread::with_size(ctx, size, internal)
                                .and_then(|other| self.prepare(other, origin))
                                .is_ok()
                    })
                });
                if let Some(size) = fits.flatten() {
                    error.message = format!(
                        "{} {} would fit: choose it under Thread size.",
                        error.message, size.name
                    );
                }
                error
            });
        }
        // "Closest standard size" is the closest one that can be made here: printable, deep enough to bite, and
        // leaving the wall behind it.
        let candidates = nearby(diameter);
        let (mut unprintable, mut unfit) = (None, None);
        for size in &candidates {
            match Thread::with_size(ctx, size, internal) {
                Err(error) => {
                    unprintable.get_or_insert(error);
                }
                Ok(thread) => match self.prepare(thread, origin) {
                    Err(error) => {
                        unfit.get_or_insert(error);
                    }
                    Ok(mut cut) => {
                        if size.name != candidates[0].name {
                            cut.note = Some(format!(
                                "{} chosen: the closest size, {}, cannot be made on this face.",
                                size.name, candidates[0].name
                            ));
                        }
                        return Ok(cut);
                    }
                },
            }
        }
        Err(unfit.or(unprintable).unwrap_or_else(|| no_size(diameter)))
    }

    fn prepare(&self, thread: Thread, origin: [f64; 3]) -> Result<Cut, StepError> {
        let mut face = self.face;
        let internal = face.internal;
        let diameter = face.radius * 2.0;
        let wanted = if internal {
            thread.bore_diameter()
        } else {
            thread.size.diameter
        };
        let tooth = thread.tooth(thread.size.pitch);
        let bite = if internal {
            (wanted + NUDGE) / 2.0 + ENVELOPE_MARGIN
        } else {
            wanted / 2.0
        } - tooth;
        if !self.resize && face.radius <= bite {
            let kind = if internal { "hole" } else { "shaft" };
            return Err(failed(format!(
                "This {kind} is ⌀{diameter:.2} mm and {} needs ⌀{wanted:.2} mm, so there is nothing for the thread to bite into. Turn on “Resize to suit the thread”, or choose a size nearer this diameter.",
                thread.size.name
            )));
        }
        let resized = if self.resize && diameter < thread.size.diameter - 0.05 {
            let long = self.length + 2.0 * NUDGE;
            let mut tool = occt::make_cylinder(wanted / 2.0, long).map_err(kernel)?;
            // A shaft is built up with a ring: a solid cylinder would fill a hollow one.
            if self.checked && !internal {
                let inside = occt::make_cylinder(face.radius - NUDGE, long).map_err(kernel)?;
                tool = boolean(1, &tool, &inside)?;
            }
            let start: [f64; 3] = std::array::from_fn(|i| origin[i] - face.direction[i] * NUDGE);
            let placement = occt::trsf_axis_frame(&start, &face.direction).map_err(kernel)?;
            let tool = occt::transform_shape(&tool, &placement, true).map_err(kernel)?;
            face.radius = wanted / 2.0;
            Some(boolean(u8::from(internal), &self.body, &tool)?)
        } else {
            None
        };
        if self.checked {
            self.check_wall(&thread, face, origin, resized.as_deref())?;
        }
        Ok(Cut {
            thread,
            face,
            origin,
            resized,
            note: None,
        })
    }

    /// Refuses a thread with less than the printer's minimum wall behind it. A shaft is looked at just inside the
    /// thread's root; a hole made bigger to suit, just outside its new wall. Otherwise a hole is only added to.
    fn check_wall(
        &self,
        thread: &Thread,
        face: CylinderData,
        origin: [f64; 3],
        resized: Option<&Solid>,
    ) -> Result<(), StepError> {
        if face.internal && resized.is_none() {
            return Ok(());
        }
        let wall = printer("min_wall_thickness");
        // As `apply` cuts it.
        let major = thread.size.diameter
            + if face.internal {
                thread.clearance + NUDGE
            } else {
                2.0 * ENVELOPE_MARGIN
            };
        let root = major / 2.0 - thread.tooth(thread.size.pitch);
        let lead = (major / 2.0).max(face.radius) + ENVELOPE_MARGIN - root;
        // The ends are chamfered anyway.
        let (from, to) = if self.length > 2.0 * lead + 0.1 {
            (lead, self.length - lead)
        } else {
            (0.0, self.length)
        };
        let (body, near, far, needed): (&Solid, f64, f64, f64) = if face.internal {
            (
                &self.body,
                face.radius,
                face.radius + wall,
                face.radius - self.face.radius + wall,
            )
        } else {
            (
                resized.unwrap_or(&self.body),
                (root - wall).max(0.0),
                root,
                self.face.radius - root + wall,
            )
        };
        let mut ring = occt::make_cylinder(far, to - from).map_err(kernel)?;
        if near > 0.0 {
            let inside = occt::make_cylinder(near, to - from).map_err(kernel)?;
            ring = boolean(1, &ring, &inside)?;
        }
        let start: [f64; 3] = std::array::from_fn(|i| origin[i] + face.direction[i] * from);
        let placement = occt::trsf_axis_frame(&start, &face.direction).map_err(kernel)?;
        let ring = occt::transform_shape(&ring, &placement, true).map_err(kernel)?;
        let behind = boolean(2, body, &ring)?;
        if occt::volume(&behind) >= occt::volume(&ring) * (1.0 - WALL_SHORTFALL) {
            return Ok(());
        }
        Err(failed(format!(
            "There is not enough material behind this thread. {} needs the wall at this face to be at least {needed:.2} mm thick, so that {wall} mm is left behind its deepest cut. {}",
            thread.size.name, self.remedy
        )))
    }
}

fn thread_length(ctx: &Context, field: &str, face_length: f64) -> Result<f64, StepError> {
    let length = ctx.value(field, face_length, Dimension::Length)?;
    Ok(if length == 0.0 {
        face_length
    } else {
        face_length.min(length)
    })
}

fn thread_origin(ctx: &Context, info: CylinderData, length: f64) -> [f64; 3] {
    let spare = info.length - length;
    let rise = info.direction[2] * info.length;
    let top = ctx
        .input("from_end")
        .and_then(Value::as_str)
        .unwrap_or("top")
        == "top";
    if spare > 1e-9 && rise.abs() > 1e-9 && top == (rise > 0.0) {
        std::array::from_fn(|i| info.origin[i] + info.direction[i] * spare)
    } else {
        info.origin
    }
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.into_iter().zip(b).map(|(x, y)| x * y).sum()
}

fn boolean(op: u8, body: &Solid, tool: &Solid) -> Result<UniquePtr<Solid>, StepError> {
    let mut tools = occt::shapes_new();
    occt::shapes_push(tools.pin_mut(), tool);
    occt::combine(op, body, &tools, 0.0).map_err(kernel)
}

fn shift(shape: &Solid, axis: [f64; 3], delta: f64) -> Result<UniquePtr<Solid>, StepError> {
    let by = axis.map(|value| value * delta);
    let transform = occt::trsf_translation(&by);
    occt::transform_shape(shape, &transform, true).map_err(kernel)
}

fn lead_cone(z: f64, bottom: f64, top: f64, lead: f64) -> Result<UniquePtr<Solid>, StepError> {
    let cone = occt::make_cone(bottom, top, lead).map_err(kernel)?;
    if z == 0.0 {
        Ok(cone)
    } else {
        shift(&cone, [0.0, 0.0, 1.0], z)
    }
}

fn apply_tool(
    body: &Solid,
    tool: &Solid,
    internal: bool,
    axis: [f64; 3],
) -> Option<UniquePtr<Solid>> {
    let before = occt::volume(body);
    let tool_volume = occt::volume(tool);
    let check = |result: UniquePtr<Solid>| {
        let after = occt::volume(&result);
        let delta = if internal {
            after - before
        } else {
            before - after
        };
        (delta > before.abs() * 1e-6
            && (tool_volume <= 0.0 || delta <= tool_volume * 1.05)
            && (internal || after > before * 0.25))
            .then_some(result)
    };
    let apply = |candidate: &Solid| {
        boolean(u8::from(!internal), body, candidate)
            .ok()
            .and_then(check)
            .or_else(|| {
                internal
                    .then(|| boolean(0, candidate, body).ok().and_then(check))
                    .flatten()
            })
    };
    apply(tool).or_else(|| {
        [NUDGE, -NUDGE].into_iter().find_map(|delta| {
            let shifted = shift(tool, axis, delta).ok()?;
            apply(&shifted)
        })
    })
}
