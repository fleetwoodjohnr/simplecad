//! SimpleCAD's geometry engine as a Node addon: OCCT shapes through the `occt`
//! shim, and `.scad3` projects through the `scad` core.

use napi::bindgen_prelude::*;
use napi_derive::napi;
use occt::ffi;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::rc::Rc;
use std::sync::Arc;

/// Chord deflection (mm) and angle (radians) the Python app meshes with.
const DEFLECTION: f64 = 0.05;
const ANGLE: f64 = 0.35;

#[napi]
pub struct Shape {
    inner: scad::rebuild::Shape,
}

impl Shape {
    fn new(inner: occt::UniquePtr<ffi::Shape>) -> Self {
        Self {
            inner: Rc::new(inner),
        }
    }
}

#[napi(object)]
pub struct FaceInfo {
    pub planar: bool,
    pub center: Vec<f64>,
    /// A point on the face itself, for the pull handle: the centre of a face
    /// with a hole in the middle is in the hole.
    pub anchor: Vec<f64>,
    pub normal: Vec<f64>,
    pub area: f64,
}

/// A slide switch's lever, measured from its end (`Shape::switch_fit`).
#[napi(object)]
pub struct SwitchFit {
    /// Along the slide, then across it, mm.
    pub lever: Vec<f64>,
    pub reach: f64,
    pub end: Vec<f64>,
    pub normal: Vec<f64>,
    pub slide: Vec<f64>,
    pub slide_on_v: bool,
    /// The turn, in degrees about `axis` through the part's own origin, that stands a cap or guard on the lever.
    pub axis: Vec<f64>,
    pub angle: f64,
}

#[napi(object)]
pub struct DisplayShape {
    pub volume: f64,
    pub faces: Vec<FaceInfo>,
    pub positions: Float32Array,
    pub normals: Float32Array,
    pub indices: Uint32Array,
    pub face_tri_start: Uint32Array,
    pub edge_points: Float32Array,
    pub edge_start: Uint32Array,
}

#[napi(object)]
pub struct MeshPart {
    pub name: String,
    pub positions: Float32Array,
    pub indices: Uint32Array,
    pub color: Option<String>,
    pub opacity: Option<f64>,
}

#[napi]
pub fn export_mesh(format: String, parts: Vec<MeshPart>) -> Result<Buffer> {
    let parts: Vec<_> = parts
        .iter()
        .map(|part| scad::export::Part {
            name: &part.name,
            positions: &part.positions,
            indices: &part.indices,
            color: part.color.as_deref(),
            opacity: part.opacity,
        })
        .collect();
    scad::export::encode(&format, &parts)
        .map(Buffer::from)
        .map_err(Error::from_reason)
}

#[napi]
pub fn export_step(parts: Vec<ClassInstance<Shape>>) -> Result<Buffer> {
    let mut shapes = ffi::shapes_new();
    for part in parts {
        ffi::shapes_push(shapes.pin_mut(), &part.inner);
    }
    ffi::write_step(&shapes).map(Buffer::from).map_err(reason)
}

fn wrap(
    result: std::result::Result<occt::UniquePtr<ffi::Shape>, occt::Exception>,
) -> Result<Shape> {
    result
        .map(Shape::new)
        .map_err(|e| Error::from_reason(e.what()))
}

fn reason(e: occt::Exception) -> Error {
    Error::from_reason(e.what())
}

/// The centroid of the face's largest triangle: on the face, unlike its centre of mass.
fn anchor(mesh: &ffi::MeshBuffers, face: usize) -> Option<Vec<f64>> {
    let point = |i: u32| {
        let i = i as usize * 3;
        [0, 1, 2].map(|k| f64::from(mesh.positions[i + k]))
    };
    let (first, last) = (
        mesh.face_tri_start[face] as usize,
        mesh.face_tri_start[face + 1] as usize,
    );
    (first..last)
        .map(|t| {
            let [a, b, c] = [0, 1, 2].map(|k| point(mesh.indices[t * 3 + k]));
            let u = [0, 1, 2].map(|k| b[k] - a[k]);
            let v = [0, 1, 2].map(|k| c[k] - a[k]);
            let cross = [
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0],
            ];
            let area = cross.iter().map(|x| x * x).sum::<f64>();
            (area, [0, 1, 2].map(|k| (a[k] + b[k] + c[k]) / 3.0))
        })
        .max_by(|x, y| x.0.total_cmp(&y.0))
        .map(|(_, centre)| centre.to_vec())
}

/// A round hole's wall: its radius, and a point and direction of its axis.
#[napi(object)]
pub struct Bore {
    pub radius: f64,
    pub point: Vec<f64>,
    pub direction: Vec<f64>,
}

/// How a part looks: its colour as `#rrggbb`, and how solid it is (none kept: the default, fully).
#[napi(object)]
pub struct Look {
    pub name: String,
    pub color: Option<String>,
    pub opacity: Option<f64>,
}

/// A change to how parts look. A colour or an opacity given is set; `reset` puts either back to the default.
#[napi(object, object_to_js = false)]
pub struct LookChange {
    pub names: Vec<String>,
    pub color: Option<String>,
    pub reset_color: bool,
    pub opacity: Option<f64>,
    pub reset_opacity: bool,
}

/// A point to snap to; an axis or straight edge runs from `point` to `end`.
#[napi(object)]
pub struct SnapCandidate {
    pub kind: String,
    pub point: Vec<f64>,
    pub end: Option<Vec<f64>>,
    pub radius: Option<f64>,
    pub face: Option<u32>,
    pub edge: Option<u32>,
}

#[napi]
impl Shape {
    /// The same number for the same geometry: a step that leaves a body alone hands back the shape it had, in a
    /// new wrapper, so a mesh made for it can be kept. Unique while any wrapper of that shape is alive.
    #[napi(getter)]
    pub fn key(&self) -> f64 {
        Rc::as_ptr(&self.inner) as usize as f64
    }

    #[napi(factory)]
    pub fn make_box(dx: f64, dy: f64, dz: f64) -> Result<Self> {
        wrap(ffi::make_box(dx, dy, dz))
    }

    #[napi]
    pub fn push_pull(&self, face: u32, distance: f64) -> Result<Shape> {
        wrap(ffi::push_pull(&self.inner, face, distance))
    }

    /// Whether face `face` is a hole (true) or a shaft (false); none for a face that is not cylindrical.
    #[napi]
    pub fn is_hole(&self, face: u32) -> Result<Option<bool>> {
        let data = ffi::cylinder_data(&*ffi::sub_face(&self.inner, face).map_err(reason)?)
            .map_err(reason)?;
        Ok(data.cylindrical.then_some(data.internal))
    }

    /// Where text on face `face` is measured from, as the Text step places it: the face's centre, then the text's
    /// X and Y directions. An error for a face that isn't flat.
    #[napi]
    pub fn text_frame(&self, face: u32) -> Result<Vec<f64>> {
        let frame = ffi::plane_frame(&*ffi::sub_face(&self.inner, face).map_err(reason)?)
            .map_err(reason)?;
        if !frame.planar {
            return Err(Error::from_reason(
                "Text can only be placed on a flat face.",
            ));
        }
        let axes = ffi::text_axes(&frame);
        Ok(frame.center.iter().copied().chain(axes).collect())
    }

    /// Face `face` as the end of a slide switch's lever (`scad::accessories::switch_fit`): its size, how far it stands
    /// out, and how a knob cap or guard is placed on it. It slides along the end's second side when `slide_on_v`.
    #[napi]
    pub fn switch_fit(&self, face: u32, slide_on_v: Option<bool>) -> Result<SwitchFit> {
        let fit = scad::accessories::switch_fit(&self.inner, face, slide_on_v)
            .map_err(Error::from_reason)?;
        Ok(SwitchFit {
            lever: fit.lever.to_vec(),
            reach: fit.reach,
            end: fit.end.to_vec(),
            normal: fit.normal.to_vec(),
            slide: fit.slide.to_vec(),
            slide_on_v: fit.slide_on_v,
            axis: fit.axis.to_vec(),
            angle: fit.angle,
        })
    }

    /// Face `face` as a round hole's wall: its radius and axis; none for any other face.
    #[napi]
    pub fn bore(&self, face: u32) -> Result<Option<Bore>> {
        let data = ffi::cylinder_data(&*ffi::sub_face(&self.inner, face).map_err(reason)?)
            .map_err(reason)?;
        Ok((data.cylindrical && data.internal).then(|| Bore {
            radius: data.radius,
            point: data.origin.to_vec(),
            direction: data.direction.to_vec(),
        }))
    }

    /// Whether some round hole of this radius has its axis along `direction` through `point`, to 0.001 mm.
    #[napi]
    pub fn has_bore(&self, radius: f64, point: Vec<f64>, direction: Vec<f64>) -> Result<bool> {
        let invalid = || Error::from_reason("A point and a direction have three coordinates.");
        let [px, py, pz] = point[..] else {
            return Err(invalid());
        };
        let [dx, dy, dz] = direction[..] else {
            return Err(invalid());
        };
        let [dx, dy, dz] = {
            let length = (dx * dx + dy * dy + dz * dz).sqrt();
            [dx / length, dy / length, dz / length]
        };
        for face in 0..ffi::faces(&self.inner).map_err(reason)?.len() as u32 {
            let data = ffi::cylinder_data(&*ffi::sub_face(&self.inner, face).map_err(reason)?)
                .map_err(reason)?;
            if !data.cylindrical || !data.internal || (data.radius - radius).abs() > 1e-4 {
                continue;
            }
            let [ax, ay, az] = data.direction;
            let along = ax * dx + ay * dy + az * dz;
            // The same line: parallel, and the other's point off it by almost nothing.
            let off = [
                data.origin[0] - px,
                data.origin[1] - py,
                data.origin[2] - pz,
            ];
            let reach = off[0] * dx + off[1] * dy + off[2] * dz;
            let miss = (0..3)
                .map(|i| (off[i] - reach * [dx, dy, dz][i]).powi(2))
                .sum::<f64>();
            if along.abs() > 1.0 - 1e-6 && miss < 1e-6 {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Whether some face has this centre and area, to 0.0001 mm (and the same part of an area).
    #[napi]
    pub fn has_face(&self, center: Vec<f64>, area: f64) -> Result<bool> {
        Ok(ffi::faces(&self.inner).map_err(reason)?.iter().any(|face| {
            (0..3)
                .all(|i| (face.center[i] - center.get(i).copied().unwrap_or(f64::NAN)).abs() < 1e-4)
                && (face.area - area).abs() <= 1e-4 * area.abs().max(1.0)
        }))
    }

    /// The optimal bounding box: min x, y, z then max x, y, z.
    #[napi]
    pub fn bounds(&self) -> Result<Vec<f64>> {
        ffi::bounds(&self.inner).map_err(reason)
    }

    #[napi]
    pub fn face_count(&self) -> Result<u32> {
        Ok(ffi::faces(&self.inner).map_err(reason)?.len() as u32)
    }

    /// The geometry this body shares with any moved copy of it, and its orientation: bodies with the same number
    /// differ only by `placement`, so one's display is the other's moved.
    #[napi]
    pub fn partner(&self) -> f64 {
        ffi::shape_partner(&self.inner) as f64
    }

    /// Where the body is placed: its location's 3×4 matrix, row by row.
    #[napi]
    pub fn placement(&self) -> Vec<f64> {
        ffi::shape_location(&self.inner)
    }

    /// The points this part offers for snapping beside its flat faces' centres (which `display` has), from the exact
    /// geometry: corners, edge middles, circle, arc and sphere centres, cylinder axes, straight edges, and the
    /// part's centre.
    #[napi]
    pub fn snap_points(&self) -> Result<Vec<SnapCandidate>> {
        let mut points: Vec<SnapCandidate> = ffi::snap_data(&self.inner)
            .map_err(reason)?
            .into_iter()
            .filter_map(|snap| {
                let kind = match snap.kind {
                    ffi::SnapType::Corner => "vertex",
                    ffi::SnapType::Midpoint => "midpoint",
                    ffi::SnapType::Center => "center",
                    ffi::SnapType::Axis => "axis",
                    ffi::SnapType::Line => "line",
                    _ => return None,
                };
                Some(SnapCandidate {
                    kind: kind.into(),
                    point: snap.point.to_vec(),
                    end: matches!(snap.kind, ffi::SnapType::Axis | ffi::SnapType::Line)
                        .then(|| snap.end.to_vec()),
                    radius: (snap.radius > 0.0).then_some(snap.radius),
                    face: u32::try_from(snap.face).ok(),
                    edge: u32::try_from(snap.edge).ok(),
                })
            })
            .collect();
        let center = ffi::volume_center(&self.inner).map_err(reason)?;
        if center.len() == 3 {
            points.push(SnapCandidate {
                kind: "part".into(),
                point: center,
                end: None,
                radius: None,
                face: None,
                edge: None,
            });
        }
        Ok(points)
    }

    /// The point of face `face` (or edge `edge`) nearest `point`, on the exact geometry.
    #[napi]
    pub fn closest_point(
        &self,
        face: Option<u32>,
        edge: Option<u32>,
        point: Vec<f64>,
    ) -> Result<Vec<f64>> {
        let part = match (face, edge) {
            (Some(face), _) => ffi::sub_face(&self.inner, face),
            (None, Some(edge)) => ffi::sub_edge(&self.inner, edge),
            (None, None) => return Err(Error::from_reason("Name a face or an edge.")),
        }
        .map_err(reason)?;
        ffi::closest_point(&part, &point).map_err(reason)
    }

    /// The low and high corner of the geometry itself, exact on round parts however finely they are drawn.
    #[napi]
    pub fn extents(&self) -> Result<Vec<f64>> {
        scad::align::exact_bounds(&self.inner)
            .map(|found| found.to_vec())
            .map_err(Error::from_reason)
    }

    #[napi]
    pub fn display(&self) -> Result<DisplayShape> {
        let mesh = ffi::mesh(&self.inner, DEFLECTION, ANGLE).map_err(reason)?;
        let faces = ffi::faces(&self.inner)
            .map_err(reason)?
            .into_iter()
            .enumerate()
            .map(|(i, f)| FaceInfo {
                planar: f.planar,
                center: f.center.to_vec(),
                anchor: anchor(&mesh, i).unwrap_or_else(|| f.center.to_vec()),
                normal: f.normal.to_vec(),
                area: f.area,
            })
            .collect();
        Ok(DisplayShape {
            volume: ffi::volume(&self.inner),
            faces,
            positions: mesh.positions.into(),
            normals: mesh.normals.into(),
            indices: mesh.indices.into(),
            face_tri_start: mesh.face_tri_start.into(),
            edge_points: mesh.edge_points.into(),
            edge_start: mesh.edge_start.into(),
        })
    }
}

#[napi(object, object_from_js = false)]
pub struct OpenedBody {
    pub id: Option<String>,
    pub name: String,
    pub visible: bool,
    /// `None` when the file holds no readable geometry for this body.
    pub shape: Option<Shape>,
}

#[napi(object, object_from_js = false)]
pub struct BodyStep {
    pub name: String,
    pub producer: String,
    pub blocked_by: Option<String>,
}

#[napi(object, object_from_js = false)]
pub struct OpenedProject {
    pub bodies: Vec<OpenedBody>,
    pub notes: Vec<String>,
    /// What a previewed step showed beside its result, as JSON: an arrangement's fit.
    pub step_note: Option<String>,
    /// What saving edits.
    pub project: Option<Project>,
}

/// What one choice about the steps using a deleted thing does besides the delete (`scad::document::Consequences`).
#[napi(object)]
pub struct DeleteConsequences {
    pub steps: Vec<String>,
    pub deleted: Vec<String>,
    pub restored: Vec<String>,
    pub changed: Vec<String>,
    pub kept: Vec<String>,
}

impl From<scad::document::Consequences> for DeleteConsequences {
    fn from(from: scad::document::Consequences) -> Self {
        DeleteConsequences {
            steps: from.steps,
            deleted: from.deleted,
            restored: from.restored,
            changed: from.changed,
            kept: from.kept,
        }
    }
}

/// The steps that use what is being deleted, what one choice does with them, and the project after it, so that taking
/// the choice rebuilds nothing again.
#[napi(object, object_from_js = false)]
pub struct DeleteChoice {
    pub users: Vec<String>,
    pub does: DeleteConsequences,
    pub after: OpenedProject,
}

fn dependents(keep: bool) -> scad::document::Dependents {
    if keep {
        scad::document::Dependents::Keep
    } else {
        scad::document::Dependents::Delete
    }
}

/// Bodies (with a group deleted with them), or one History step.
fn removal<'a>(
    bodies: &'a [String],
    group: Option<&'a str>,
    step: Option<&'a str>,
) -> scad::document::Removal<'a> {
    match step {
        Some(step) => scad::document::Removal::Step(step),
        None => scad::document::Removal::Bodies(bodies, group),
    }
}

#[napi(object, object_to_js = false)]
pub struct ShownBody<'a> {
    pub id: Option<String>,
    pub name: String,
    pub shape: ClassInstance<'a, Shape>,
}

#[napi(object)]
pub struct HistoryDepth {
    pub undo: u32,
    pub redo: u32,
}

/// A project at one point of the session: its model, and the file it came from,
/// whose geometry and assets every save carries over.
#[napi]
pub struct Project {
    model: scad::document::Model,
    original: Arc<Vec<u8>>,
    /// The model's step signatures, when a rebuild just worked them out: the next history move starts from them.
    signatures: Option<Arc<BTreeMap<String, String>>>,
}

/// A shaft and a hole that go together: the round faces, and the concentric placement's settings.
#[napi(object)]
pub struct RoundFit {
    pub moving: u32,
    pub target: u32,
    pub flip: bool,
    pub offset: f64,
}

/// A copy of chosen parts, as a project to paste, and those copied as solids without their history.
#[napi(object)]
pub struct CopiedParts {
    pub data: Buffer,
    pub solid: Vec<String>,
}

/// A face or edge of a named body, by its index in the body's own order.
#[napi(object, object_to_js = false)]
pub struct BodyPart {
    pub body: String,
    pub index: u32,
}

/// What a printer needs of a body: valid, watertight, one piece.
#[napi(object, object_from_js = false)]
pub struct BodyHealth {
    pub valid: bool,
    pub open_edges: u32,
    pub solids: u32,
    /// The least gap between opposed planar faces, mm.
    pub thinnest_wall: Option<f64>,
    /// The lengths of edges shorter than the printer's smallest feature.
    pub short_edges: Vec<f64>,
}

#[napi(object, object_from_js = false)]
pub struct Group {
    pub name: String,
    pub members: Vec<String>,
}

/// A step of the model: its name, type (`push_pull`, `box`...) and state
/// (`ok`, `suppressed`, `failed`, `needs_attention`) as last built.
#[napi(object, object_from_js = false)]
pub struct Step {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub state: String,
    pub message: Option<String>,
    pub missing_input: Option<MissingInput>,
    /// A Combine's other lost tools, repaired together with `missing_input`.
    pub more_missing: Vec<MissingInput>,
    pub face_settings: Option<HashMap<String, String>>,
    pub shape_settings: Option<HashMap<String, String>>,
    pub matching_thread: Option<HashMap<String, String>>,
    pub construction_plane: Option<HashMap<String, Vec<f64>>>,
    pub reference_point: Option<Vec<f64>>,
    pub reference_axis: Option<Vec<f64>>,
}

impl From<scad::document::StepSummary> for Step {
    fn from(step: scad::document::StepSummary) -> Self {
        let missing = |reference: scad::document::MissingInput| MissingInput {
            name: reference.name,
            object_id: reference.object_id,
            face: reference.face,
        };
        Step {
            id: step.id,
            name: step.name,
            kind: step.kind,
            state: step.state,
            message: step.message,
            missing_input: step.missing_input.map(missing),
            more_missing: step.more_missing.into_iter().map(missing).collect(),
            face_settings: step.face_settings,
            shape_settings: step.shape_settings,
            matching_thread: step.matching_thread,
            construction_plane: step.construction_plane,
            reference_point: step.reference_point,
            reference_axis: step.reference_axis,
        }
    }
}

#[napi(object, object_from_js = false)]
pub struct MissingInput {
    pub name: String,
    pub object_id: String,
    pub face: bool,
}

#[napi(object, object_to_js = false)]
pub struct ReferenceRepair {
    pub step_id: String,
    pub missing_id: String,
    pub replacement_id: Option<String>,
    pub replacement_name: String,
    pub face: Option<u32>,
    /// A Combine's other lost tools, each with its replacement body's ID.
    pub more: Option<Vec<MoreRepair>>,
}

#[napi(object, object_to_js = false)]
pub struct MoreRepair {
    pub missing_id: String,
    pub replacement_id: Option<String>,
    pub replacement_name: String,
}

#[napi(object, object_from_js = false)]
pub struct Pulled {
    pub project: Project,
    pub shape: Shape,
    /// What the step reported for its preview, as JSON: a hole's rated places.
    pub note: Option<String>,
}

/// A part placed on another's face, and (placed by face edges) the note the window drags and draws guides by, as JSON.
#[napi(object, object_from_js = false)]
pub struct Placed {
    pub project: Project,
    pub shape: Shape,
    pub note: Option<String>,
}

#[napi(object, object_from_js = false)]
pub struct StackContact {
    /// Which of the parts given, and its face.
    pub part: u32,
    pub face: u32,
}

#[napi(object, object_from_js = false)]
pub struct CreatedShape {
    pub project: Project,
    pub name: String,
    pub shape: Shape,
}

#[napi(object, object_from_js = false)]
pub struct ImportedModel {
    pub project: Project,
    pub bodies: Vec<OpenedBody>,
}

#[napi(object, object_from_js = false)]
pub struct SketchSolution {
    pub recipe: String,
    pub message: String,
    pub solved: bool,
}

#[napi(object, object_to_js = false)]
pub struct SketchDraftRequest {
    pub id: String,
    pub creating: bool,
    pub recipe: String,
}

#[napi(object, object_to_js = false)]
pub struct SketchSolidRequest {
    pub kind: String,
    pub profiles: Vec<String>,
    pub inputs: String,
}

#[napi(object)]
pub struct StackRequest {
    pub moving_name: String,
    pub moving_face: u32,
    pub target_name: String,
    pub target_face: u32,
    pub operation: String,
    pub offset: f64,
    pub rotation: f64,
    pub flip: bool,
    pub horizontal: String,
    pub vertical: String,
    pub horizontal_gap: f64,
    pub vertical_gap: f64,
    /// The moving parts' own side that goes to `horizontal` / `vertical`; unset, the same side.
    pub moving_horizontal: Option<String>,
    pub moving_vertical: Option<String>,
    pub view_direction: Option<Vec<f64>>,
    pub view_up: Option<Vec<f64>>,
}

#[napi(object)]
pub struct TransformRequest {
    pub kind: String,
    pub values: Vec<String>,
    pub pivot: Option<Vec<f64>>,
    pub axis: Option<Vec<f64>>,
}

#[napi(object, object_to_js = false)]
pub struct FaceFeatureRequest<'a> {
    pub kind: String,
    pub body: String,
    pub face: u32,
    pub inputs: HashMap<String, String>,
    pub position: Option<Vec<f64>>,
    pub target: Option<ShownBody<'a>>,
    /// A texture's other faces of the same part.
    pub also: Option<Vec<u32>>,
}

/// A distance as the Pull tool stores it: the number as typed (`50.75`, `5`).
fn expression(distance: f64) -> String {
    format!("{distance}")
}

/// A new placement's settings as the Align step saves them, without the faces.
fn stack_inputs(edit: &StackRequest) -> serde_json::Value {
    let mut inputs = serde_json::json!({
        "operation": edit.operation, "offset": expression(edit.offset),
        "rotation": expression(edit.rotation), "flip": edit.flip,
    });
    if edit.operation != "concentric" {
        inputs["placement_mode"] = serde_json::json!("edge_gap");
        inputs["horizontal"] = serde_json::json!(edit.horizontal);
        inputs["vertical"] = serde_json::json!(edit.vertical);
        inputs["horizontal_gap"] = serde_json::json!(expression(edit.horizontal_gap));
        inputs["vertical_gap"] = serde_json::json!(expression(edit.vertical_gap));
        // Only when chosen, so a placement made the old way saves as before.
        if let Some(side) = &edit.moving_horizontal {
            inputs["moving_horizontal"] = serde_json::json!(side);
        }
        if let Some(side) = &edit.moving_vertical {
            inputs["moving_vertical"] = serde_json::json!(side);
        }
        if let (Some(direction), Some(up)) = (&edit.view_direction, &edit.view_up) {
            inputs["view_direction"] = serde_json::json!(direction);
            inputs["view_up"] = serde_json::json!(up);
        }
    }
    inputs
}

fn bounds_for<'a>(shapes: impl IntoIterator<Item = &'a ffi::Shape>) -> Result<[f64; 6]> {
    let mut low = [f64::INFINITY; 3];
    let mut high = [f64::NEG_INFINITY; 3];
    for shape in shapes {
        let bounds = ffi::bounds(shape).map_err(reason)?;
        for axis in 0..3 {
            low[axis] = low[axis].min(bounds[axis]);
            high[axis] = high[axis].max(bounds[axis + 3]);
        }
    }
    Ok([low[0], low[1], low[2], high[0], high[1], high[2]])
}

fn import_offset(current: [f64; 6], incoming: [f64; 6]) -> [f64; 3] {
    let gap = ((incoming[3] - incoming[0]) * 0.15).max(10.0);
    [
        current[3] + gap - incoming[0],
        current[1] - incoming[1],
        current[2] - incoming[2],
    ]
    .map(|axis| (axis * 10_000.0).round() / 10_000.0)
}

impl Project {
    fn import_native(
        &self,
        bytes: &[u8],
        limit: u32,
        visible: &[ClassInstance<Shape>],
    ) -> Result<ImportedModel> {
        let source = scad::project::read(bytes).map_err(Error::from_reason)?;
        if source.bodies.is_empty() {
            return Err(Error::from_reason("The source project contains no bodies."));
        }
        if source.bodies.len() > limit as usize {
            return Err(Error::from_reason(
                "This import would exceed the project's body limit.",
            ));
        }
        let geometry = scad::document::parts(&source).map_err(Error::from_reason)?;
        let offset = if visible.is_empty() {
            [0.0; 3]
        } else {
            import_offset(
                bounds_for(visible.iter().map(|part| &**part.inner))?,
                bounds_for(
                    geometry
                        .iter()
                        .filter_map(|body| body.shape.as_ref().map(|shape| &***shape)),
                )?,
            )
        };
        let (model, parts) = self
            .model
            .import_project(&source, bytes, geometry, offset)
            .map_err(Error::from_reason)?;
        let bodies = parts
            .into_iter()
            .zip(&source.bodies)
            .map(|(body, source)| OpenedBody {
                id: None,
                name: body.name,
                visible: source.visible,
                shape: body.shape.map(|inner| Shape { inner }),
            })
            .collect();
        Ok(ImportedModel {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            bodies,
        })
    }

    fn shown_shapes(&self, shown: Vec<ShownBody>) -> HashMap<String, scad::rebuild::Shape> {
        let shown: HashMap<_, _> = shown
            .into_iter()
            .map(|body| (body.id.unwrap_or(body.name), body.shape.inner.clone()))
            .collect();
        self.model.payload["bodies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|body| {
                let id = body["id"].as_str()?;
                let prior = shown
                    .get(id)
                    .or_else(|| shown.get(body["name"].as_str()?))?;
                Some((id.to_owned(), prior.clone()))
            })
            .collect()
    }

    fn rebuilt_model(
        &self,
        model: scad::document::Model,
        report: scad::rebuild::Report,
    ) -> OpenedProject {
        let hidden: std::collections::HashSet<_> = model.payload["bodies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|body| body["visible"].as_bool() == Some(false))
            .filter_map(|body| body["id"].as_str())
            .collect();
        let signatures = Some(Arc::new(report.signatures));
        let step_note = report.notes.values().next().map(|note| note.to_string());
        let bodies = report
            .bodies
            .into_iter()
            .map(|body| OpenedBody {
                name: body.name,
                visible: !hidden.contains(body.id.as_str()),
                id: Some(body.id),
                shape: body.shape.map(|inner| Shape { inner }),
            })
            .collect();
        OpenedProject {
            bodies,
            notes: Vec::new(),
            step_note,
            project: Some(Project {
                model,
                original: self.original.clone(),
                signatures,
            }),
        }
    }
}

#[napi]
impl Project {
    #[napi]
    pub fn import_model(
        &self,
        bytes: Uint8Array,
        name: String,
        format: String,
        limit: u32,
        visible: Vec<ClassInstance<Shape>>,
    ) -> Result<ImportedModel> {
        if format == "scad3" {
            return self.import_native(&bytes, limit, &visible);
        }
        let mut parts = match format.as_str() {
            "step" => ffi::read_step(&bytes, &name).map_err(reason),
            "brep" => ffi::read_brep_parts(&bytes, &name).map_err(reason),
            "iges" => scad::iges::read(&bytes, &name).map_err(Error::from_reason),
            "stl" | "obj" | "3mf" | "gltf" | "glb" => {
                scad::mesh_import::read(&format, &bytes, &name).map_err(Error::from_reason)
            }
            _ => Err(Error::from_reason("Choose a supported model file.")),
        }?;
        if parts.len() > limit as usize {
            return Err(Error::from_reason(
                "This import would exceed the project's body limit.",
            ));
        }
        let offset = if visible.is_empty() {
            [0.0; 3]
        } else {
            let current = bounds_for(visible.iter().map(|part| &**part.inner))?;
            let incoming = bounds_for(parts.iter().map(|part| &*part.shape))?;
            import_offset(current, incoming)
        };
        let shift = ffi::trsf_translation(&offset);
        let assets = parts
            .iter_mut()
            .map(|part| {
                let asset = ffi::write_brep(&part.shape).map_err(reason)?;
                let placed = if offset == [0.0; 3] {
                    asset.clone()
                } else {
                    part.shape = ffi::transform_shape(&part.shape, &shift, true).map_err(reason)?;
                    ffi::write_brep(&part.shape).map_err(reason)?
                };
                Ok(scad::document::ImportedPart {
                    name: part.name.clone(),
                    asset,
                    placed,
                    note: part.note.clone(),
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let mut model = self.model.clone();
        let names = model
            .add_imports(assets, offset)
            .map_err(Error::from_reason)?;
        let bodies = names
            .into_iter()
            .zip(parts)
            .map(|(name, part)| OpenedBody {
                id: None,
                name,
                visible: true,
                shape: Some(Shape::new(part.shape)),
            })
            .collect();
        Ok(ImportedModel {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            bodies,
        })
    }

    #[napi]
    pub fn add_shape(
        &self,
        kind: String,
        inputs: std::collections::HashMap<String, String>,
        name: Option<String>,
    ) -> Result<CreatedShape> {
        let mut model = self.model.clone();
        let (name, inner) = scad::rebuild::create_named_primitive(
            &mut model,
            &kind,
            serde_json::json!(inputs),
            name.as_deref(),
        )
        .map_err(Error::from_reason)?;
        Ok(CreatedShape {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            name,
            shape: Shape::new(inner),
        })
    }
    #[napi]
    pub fn place(&self, moving: &Shape, target: &Shape, edit: StackRequest) -> Result<Placed> {
        use scad::align::PickedFace;
        let mut model = self.model.clone();
        let inputs = stack_inputs(&edit);
        let (placed, note) = scad::align::place(
            &mut model,
            PickedFace {
                name: &edit.moving_name,
                shape: &moving.inner,
                index: edit.moving_face,
            },
            PickedFace {
                name: &edit.target_name,
                shape: &target.inner,
                index: edit.target_face,
            },
            inputs,
        )
        .map_err(Error::from_reason)?;
        Ok(Placed {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            shape: Shape::new(placed),
            note: note.map(|note| note.to_string()),
        })
    }

    /// Where `moving` would go into or over a round part of `target`, the likeliest first.
    #[napi]
    pub fn round_fits(&self, moving: &Shape, target: &Shape) -> Result<Vec<RoundFit>> {
        let fits = scad::connect::round_fits(&moving.inner, &target.inner);
        let fits = fits.map_err(Error::from_reason)?.into_iter();
        Ok(fits
            .map(|fit| RoundFit {
                moving: fit.moving,
                target: fit.target,
                flip: fit.flip,
                offset: fit.offset,
            })
            .collect())
    }

    /// The faces Connect would join `first` and `second` on, as [first's, second's]: the largest touching flat
    /// faces, or with `threaded` a shaft and a hole on one axis; None when there are none to suggest.
    #[napi]
    pub fn connect_faces(
        &self,
        first: &Shape,
        second: &Shape,
        threaded: bool,
    ) -> Result<Option<Vec<u32>>> {
        let found = if threaded {
            scad::connect::threaded_faces(&first.inner, &second.inner)
                .map(|pairs| pairs.first().map(|&(a, b)| vec![a, b]))
        } else {
            scad::connect::contact_faces(&first.inner, &second.inner)
                .map(|pairs| pairs.first().map(|pair| vec![pair.a, pair.b]))
        };
        found.map_err(Error::from_reason)
    }

    /// The chosen parts and groups with their history, as a project that pasting imports.
    #[napi]
    pub fn copy_parts(&self, items: Vec<String>, shown: Vec<ShownBody>) -> Result<CopiedParts> {
        let copied = self
            .model
            .copy_parts(&items, &self.original, &self.shown_shapes(shown))
            .map_err(Error::from_reason)?;
        Ok(CopiedParts {
            data: copied.project.into(),
            solid: copied.solid,
        })
    }

    /// The face a new Stack of `parts` onto face `target_face` of `target` sets down.
    #[napi]
    pub fn stack_contact(
        &self,
        parts: Vec<ClassInstance<Shape>>,
        target: &Shape,
        target_face: u32,
        concentric: bool,
    ) -> Result<StackContact> {
        let shapes: Vec<&occt::Shape> = parts.iter().map(|part| &**part.inner).collect();
        let (part, face) = scad::align::contact(&shapes, (&target.inner, target_face), concentric)
            .map_err(Error::from_reason)?;
        Ok(StackContact {
            part: part as u32,
            face,
        })
    }

    /// A Stack of several parts as one step: `edit`'s moving face is set down and the `also` parts move with it.
    #[napi]
    pub fn add_stack(
        &self,
        edit: StackRequest,
        also: Vec<String>,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let mut model = self.model.clone();
        let report = model
            .add_stack(
                (&edit.moving_name, edit.moving_face),
                &also,
                (&edit.target_name, edit.target_face),
                stack_inputs(&edit),
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    #[napi]
    pub fn transform(&self, body: String, shape: &Shape, edit: TransformRequest) -> Result<Pulled> {
        let vec3 = |v: &[f64]| v.len() == 3 && v.iter().all(|n| n.is_finite() && n.abs() <= 1e9);
        let invalid = || Error::from_reason("Enter a valid move or rotation.");
        if edit.pivot.as_deref().is_some_and(|v| !vec3(v))
            || edit
                .axis
                .as_deref()
                .is_some_and(|v| !vec3(v) || v.iter().all(|n| n.abs() <= 1e-9))
        {
            return Err(invalid());
        }
        let (label, inputs) = match (edit.kind.as_str(), edit.values.as_slice(), edit.axis) {
            ("move", [x, y, z], None) => ("Move", serde_json::json!({ "dx": x, "dy": y, "dz": z })),
            ("rotate", [x, y, z], None) => (
                "Rotate",
                serde_json::json!({
                    "rx": x, "ry": y, "rz": z, "order": "xyz", "pivot": edit.pivot,
                }),
            ),
            ("rotate", [angle], Some(axis)) => (
                "Rotate",
                serde_json::json!({
                    "axis": axis, "angle": angle, "pivot": edit.pivot,
                }),
            ),
            _ => return Err(invalid()),
        };
        let mut model = self.model.clone();
        let moved = scad::rebuild::create_transform(&mut model, &body, &shape.inner, label, inputs)
            .map_err(Error::from_reason)?;
        Ok(Pulled {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            shape: Shape::new(moved),
            note: None,
        })
    }

    #[napi]
    pub fn add_offset_plane(
        &self,
        body: String,
        face: u32,
        distance: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let mut model = self.model.clone();
        let report = model
            .add_offset_plane(
                &body,
                face,
                &distance,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// A construction plane, axis or point from picked faces and edges; `inputs` is its settings as JSON.
    #[napi]
    pub fn add_construction(
        &self,
        kind: String,
        faces: Vec<BodyPart>,
        edges: Vec<BodyPart>,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The construction settings could not be read."))?;
        let parts = |list: Vec<BodyPart>| {
            list.into_iter()
                .map(|part| (part.body, part.index))
                .collect::<Vec<_>>()
        };
        let mut model = self.model.clone();
        let report = model
            .add_construction(
                &kind,
                &parts(faces),
                &parts(edges),
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Line the named bodies up in a row; `inputs` is the row's settings as JSON.
    #[napi]
    pub fn add_arrangement(
        &self,
        bodies: Vec<String>,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The arrangement settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_arrangement(&bodies, inputs, &self.original, &self.shown_shapes(shown))
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// A face pattern edited from History; `inputs` is the whole of its settings as JSON, with any picks made again.
    #[napi]
    pub fn edit_arrangement(
        &self,
        step_id: String,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The arrangement settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .edit_arrangement(&step_id, inputs, &self.original, &self.shown_shapes(shown))
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// A drawer's organizer: `layout` is the whole of it as JSON (`scad::organizer`). `step_id`: the saved one it replaces.
    #[napi]
    pub fn lay_out_drawer(
        &self,
        step_id: Option<String>,
        layout: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let layout = serde_json::from_str(&layout)
            .map_err(|_| Error::from_reason("The drawer's layout could not be read."))?;
        let mut model = self.model.clone();
        let shown = self.shown_shapes(shown);
        let report = match step_id {
            Some(step) => model.edit_organizer(&step, layout, &self.original, &shown),
            None => model.add_organizer(layout, &self.original, &shown),
        }
        .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Delete the named bodies with the steps that make them, as SimpleCAD 0.4 deletes; `group`: a group deleted
    /// with them, its members being `bodies`.
    #[napi]
    pub fn delete_bodies(
        &self,
        bodies: Vec<String>,
        group: Option<String>,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let mut model = self.model.clone();
        let report = model
            .delete_bodies(
                &bodies,
                group.as_deref(),
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// The steps that use these bodies, or History step `step`, found without a rebuild (`Model::delete_users`).
    #[napi]
    pub fn delete_users(
        &self,
        bodies: Vec<String>,
        group: Option<String>,
        step: Option<String>,
    ) -> Result<Option<Vec<String>>> {
        self.model
            .delete_users(removal(&bodies, group.as_deref(), step.as_deref()))
            .map_err(Error::from_reason)
    }

    /// What deleting these bodies, or History step `step`, would do with the steps that use them deleted too, or with
    /// `keep` left as they built. The project is not changed.
    #[napi]
    pub fn delete_choice(
        &self,
        bodies: Vec<String>,
        group: Option<String>,
        step: Option<String>,
        keep: bool,
        shown: Vec<ShownBody>,
    ) -> Result<DeleteChoice> {
        let (users, choice) = self
            .model
            .delete_choice(
                removal(&bodies, group.as_deref(), step.as_deref()),
                dependents(keep),
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(DeleteChoice {
            users,
            does: choice.does.into(),
            after: self.rebuilt_model(choice.model, choice.report),
        })
    }

    /// Deletes as `delete_choice` describes (`Model::delete`).
    #[napi]
    pub fn delete_with(
        &self,
        bodies: Vec<String>,
        group: Option<String>,
        step: Option<String>,
        keep: bool,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let mut model = self.model.clone();
        let report = model
            .delete(
                removal(&bodies, group.as_deref(), step.as_deref()),
                dependents(keep),
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Section Replace: the replacement body's face set into the target's; `inputs` is its settings as JSON.
    #[napi]
    pub fn add_section_replace(
        &self,
        target: BodyPart,
        replacement: BodyPart,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The section settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_section_replace(
                (&target.body, target.index),
                (&replacement.body, replacement.index),
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// A lid, cap, base or plug made to fit a face; `inputs` is its settings as JSON.
    #[napi]
    pub fn add_fitted_part(
        &self,
        part: BodyPart,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_fitted_part(
                (&part.body, part.index),
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// What could be made to fit a face of `shape`, the likeliest first: lid, cap, base or plug.
    #[napi]
    pub fn fitted_kinds(&self, shape: &Shape, face: u32) -> Result<Vec<String>> {
        let kinds = scad::fitted::kinds(&shape.inner, face).map_err(Error::from_reason)?;
        Ok(kinds.into_iter().map(String::from).collect())
    }

    /// The groups: each name with its members (bodies or other groups).
    #[napi]
    pub fn groups(&self) -> Vec<Group> {
        self.model
            .groups()
            .into_iter()
            .map(|(name, members)| Group { name, members })
            .collect()
    }

    /// Group the named bodies or groups: one undoable step, nothing rebuilt.
    #[napi]
    pub fn group(&self, members: Vec<String>) -> Result<Project> {
        let mut model = self.model.clone();
        model.group(&members).map_err(Error::from_reason)?;
        Ok(Project {
            model,
            original: self.original.clone(),
            signatures: None,
        })
    }

    /// How each part looks, where it was set.
    #[napi]
    pub fn appearances(&self) -> Vec<Look> {
        self.model
            .appearances()
            .into_iter()
            .map(|each| Look {
                name: each.name,
                color: each.color,
                opacity: each.opacity,
            })
            .collect()
    }

    /// New colours or opacities for parts, as one step of the history.
    #[napi]
    pub fn set_appearance(&self, change: LookChange) -> Result<Project> {
        let mut model = self.model.clone();
        let color = if change.reset_color {
            Some(None)
        } else {
            change.color.map(Some)
        };
        let opacity = if change.reset_opacity {
            Some(None)
        } else {
            change.opacity.map(Some)
        };
        model
            .set_appearance(&change.names, color, opacity)
            .map_err(Error::from_reason)?;
        Ok(Project {
            model,
            original: self.original.clone(),
            signatures: None,
        })
    }

    #[napi]
    pub fn ungroup(&self, name: String) -> Result<Project> {
        let mut model = self.model.clone();
        model.ungroup(&name).map_err(Error::from_reason)?;
        Ok(Project {
            model,
            original: self.original.clone(),
            signatures: None,
        })
    }

    /// A threaded pair: the round faces `face_a` of `body_a` and `face_b` of `body_b` (face indices in each body),
    /// a shaft and its hole; `inputs` is its settings as JSON.
    #[napi]
    pub fn add_threaded_connection(
        &self,
        body_a: String,
        face_a: u32,
        body_b: String,
        face_b: u32,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The thread settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_threaded_connection(
                (&body_a, face_a),
                (&body_b, face_b),
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// A clip joint (printed connectors, snap tabs or tab & slot keys) between face `face_a` of `body_a` and face `face_b` of `body_b` (face indices
    /// in each body); `inputs` is its settings as JSON.
    #[napi]
    pub fn add_clip_joint(
        &self,
        body_a: String,
        face_a: u32,
        body_b: String,
        face_b: u32,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The clip settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_clip_joint(
                (&body_a, face_a),
                (&body_b, face_b),
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// A hinge along edge `edge` (a display edge index) of `fixed`, swinging `swinging`; `inputs` is its settings
    /// as JSON.
    #[napi]
    pub fn add_hinge(
        &self,
        fixed: String,
        edge: u32,
        swinging: String,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The hinge settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_hinge(
                &fixed,
                edge,
                &swinging,
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Fillet or chamfer the given edges of one body (indices into its display edges).
    #[napi]
    pub fn add_edge_finish(
        &self,
        kind: String,
        body: String,
        edges: Vec<u32>,
        value: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let mut model = self.model.clone();
        let report = model
            .add_edge_finish(
                &kind,
                &body,
                &edges,
                &value,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// `inputs` is the step's settings as JSON: expressions as strings, directions as `[x, y, z]`.
    #[napi]
    pub fn add_body_operation(
        &self,
        kind: String,
        body: String,
        inputs: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&inputs)
            .map_err(|_| Error::from_reason("The operation settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .add_body_operation(
                &kind,
                &body,
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    #[napi]
    pub fn add_face_feature(&self, shape: &Shape, request: FaceFeatureRequest) -> Result<Pulled> {
        let FaceFeatureRequest {
            kind,
            body,
            face,
            inputs,
            position,
            target,
            also,
        } = request;
        let mut model = self.model.clone();
        let mut inputs = serde_json::json!(inputs);
        if let Some(also) = also.filter(|also| !also.is_empty()) {
            inputs["also"] = serde_json::json!(also);
        }
        for key in [
            "counterbore_diameter",
            "counterbore_depth",
            "countersink_diameter",
        ] {
            if inputs[key].as_str() == Some("") {
                inputs.as_object_mut().unwrap().remove(key);
            }
        }
        for flag in ["left_hand", "resize"] {
            if let Some(value) = inputs[flag].as_str() {
                inputs[flag] = serde_json::json!(value == "true");
            }
        }
        // A hole's places on the face, and whether a preview asks how they rate.
        if let Some(text) = inputs["positions"].as_str() {
            inputs["positions"] = serde_json::from_str(text)
                .map_err(|_| Error::from_reason("The hole's places couldn't be read."))?;
        }
        if let Some(value) = inputs["spots"].as_str() {
            inputs["spots"] = serde_json::json!(value == "true");
        }
        if let Some(position) = position {
            if position.len() != 3 || position.iter().any(|value| !value.is_finite()) {
                return Err(Error::from_reason("Select a position on the face."));
            }
            // For a hole this is where the face was clicked: it goes in the middle unless the middle is empty.
            let key = if kind == "hole" { "click" } else { "position" };
            inputs[key] = serde_json::json!(position);
        }
        let (inner, note) = scad::rebuild::create_noted_face_feature(
            &mut model,
            scad::align::PickedFace {
                name: &body,
                shape: &shape.inner,
                index: face,
            },
            &kind,
            inputs,
            target.as_ref().map(|target| scad::rebuild::FaceTarget {
                name: &target.name,
                shape: &target.shape.inner,
            }),
        )
        .map_err(Error::from_reason)?;
        Ok(Pulled {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            shape: Shape::new(inner),
            note: note.map(|note| note.to_string()),
        })
    }

    /// Push/pull face `face` of `shape` (the body `body` as shown) by `distance`
    /// mm: the new shape, and this project with the step recorded as the Pull tool would.
    #[napi]
    pub fn push_pull(
        &self,
        body: String,
        shape: &Shape,
        face: u32,
        distance: f64,
    ) -> Result<Pulled> {
        let f = ffi::face_fingerprint(&shape.inner, face).map_err(reason)?;
        let pulled = ffi::push_pull(&shape.inner, face, distance).map_err(reason)?;
        let fingerprint = serde_json::json!({
            "kind": "face", "geometry": f.geometry, "measure": f.measure, "center": f.center,
            "direction": if f.has_direction { serde_json::json!(f.direction) } else { serde_json::Value::Null },
            "radius": if f.has_radius { serde_json::json!(f.radius) } else { serde_json::Value::Null },
            "neighbours": [],
        });
        let mut model = self.model.clone();
        let reference = model.face_ref(&body, face, fingerprint);
        let brep = ffi::write_brep(&pulled).map_err(reason)?;
        model
            .push_pull(&body, reference, &expression(distance), brep)
            .map_err(Error::from_reason)?;
        Ok(Pulled {
            project: Project {
                model,
                original: self.original.clone(),
                signatures: None,
            },
            shape: Shape::new(pulled),
            note: None,
        })
    }

    /// This project with the steps recorded since `earlier`, itself from before them, made one Undo.
    #[napi]
    pub fn grouped_since(&self, earlier: &Project, label: String) -> Result<Project> {
        let mut model = self.model.clone();
        model
            .group_since(&earlier.model, &label)
            .map_err(Error::from_reason)?;
        Ok(Project {
            model,
            original: self.original.clone(),
            signatures: self.signatures.clone(),
        })
    }

    /// The IDs of the steps this model has and `earlier` does not, in order.
    #[napi]
    pub fn steps_since(&self, earlier: &Project) -> Vec<String> {
        let ids = |project: &Project| -> Vec<String> {
            project.model.payload["features"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|step| step["id"].as_str().map(String::from))
                .collect()
        };
        let known: std::collections::HashSet<String> = ids(earlier).into_iter().collect();
        let mut made = ids(self);
        made.retain(|id| !known.contains(id));
        made
    }

    /// Every step of the model, in order, as the History panel lists them.
    #[napi]
    pub fn steps(&self) -> Vec<Step> {
        self.model.steps().into_iter().map(Step::from).collect()
    }

    /// `steps`, with each that reads the same in `earlier` given as its place in that project's list.
    #[napi]
    pub fn steps_after(&self, earlier: &Project) -> Vec<Either<u32, Step>> {
        self.model
            .steps_after(&earlier.model)
            .into_iter()
            .map(|step| match step {
                Ok(at) => Either::A(at as u32),
                Err(step) => Either::B((*step).into()),
            })
            .collect()
    }

    #[napi]
    pub fn history_depth(&self) -> HistoryDepth {
        let count = |stack| self.model.history_len(stack) as u32;
        HistoryDepth {
            undo: count("undo"),
            redo: count("redo"),
        }
    }

    /// Reads the saved results a rebuild reuses, and keeps them decoded, so the first Undo or edit after opening a
    /// large project doesn't wait for them; nothing about the project changes. SimpleCAD 0.4 did this while opening.
    #[napi]
    pub fn warm(&self, shown: Vec<ShownBody>) -> Result<()> {
        let mut model = self.model.clone();
        scad::rebuild::rebuild(
            &mut model,
            &self.original,
            &self.shown_shapes(shown),
            &BTreeSet::new(),
        )
        .map_err(Error::from_reason)?;
        Ok(())
    }

    /// Move through actions saved in the project, keeping the inverse patches
    /// for redo and using the same rebuild as the CLI history check.
    #[napi]
    pub fn move_history(&self, offset: i32, shown: Vec<ShownBody>) -> Result<OpenedProject> {
        let count = offset.unsigned_abs();
        let depth = self.history_depth();
        let redo = offset > 0;
        if count == 0 || count > if redo { depth.redo } else { depth.undo } {
            return Err(Error::from_reason("There is no such history point."));
        }
        let old_shapes = self.shown_shapes(shown);
        let mut model = self.model.clone();
        let mut stale = BTreeSet::new();
        let mut signatures = match &self.signatures {
            Some(known) => (**known).clone(),
            None => scad::signatures::signatures(&model.payload)
                .ok_or_else(|| Error::from_reason("This project's history could not be read."))?,
        };
        for _ in 0..count {
            let (moved, next) = model
                .move_history_from(redo, signatures)
                .map_err(Error::from_reason)?;
            stale.extend(moved);
            signatures = next;
        }
        let mut report = scad::rebuild::rebuild_with(
            &mut model,
            &self.original,
            &old_shapes,
            &stale,
            Some(signatures),
        )
        .map_err(Error::from_reason)?;
        // A body brought back as the shown one moved comes back as that one placed there: the window moves its
        // display instead of meshing the body again.
        for body in &mut report.bodies {
            if let (Some(shown), Some(restored)) = (old_shapes.get(&body.id), &body.shape)
                && let Some(moved) = scad::document::as_moved_copy(shown, restored)
            {
                body.shape = Some(moved);
            }
        }
        Ok(self.rebuilt_model(model, report))
    }

    #[napi]
    pub fn repair_input(
        &self,
        request: ReferenceRepair,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        // A body made this session may have no ID on the window's side yet: find it by name.
        let body_id = |id: Option<&str>, name: &str| {
            id.or_else(|| {
                self.model.payload["bodies"]
                    .as_array()?
                    .iter()
                    .find(|body| body["name"] == name)?["id"]
                    .as_str()
            })
            .map(String::from)
            .ok_or_else(|| Error::from_reason("Select an existing replacement body."))
        };
        let more = request
            .more
            .unwrap_or_default()
            .into_iter()
            .map(|repair| {
                Ok((
                    repair.missing_id,
                    body_id(repair.replacement_id.as_deref(), &repair.replacement_name)?,
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        let body_id = body_id(request.replacement_id.as_deref(), &request.replacement_name)?;
        let old_shapes = self.shown_shapes(shown);
        let mut model = self.model.clone();
        let report = model
            .repair_reference(
                &request.step_id,
                &request.missing_id,
                &body_id,
                request.face,
                &more,
                &self.original,
                &old_shapes,
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Keep a step that needs repair as it last built (`Model::keep_last_good`).
    #[napi]
    pub fn keep_last_good(&self, step_id: String, shown: Vec<ShownBody>) -> Result<OpenedProject> {
        let old_shapes = self.shown_shapes(shown);
        let mut model = self.model.clone();
        let report = model
            .keep_last_good(&step_id, &self.original, &old_shapes)
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Each body's latest step, and the step to keep or repair before it can change.
    #[napi]
    pub fn body_steps(&self) -> Vec<BodyStep> {
        self.model
            .body_steps()
            .into_iter()
            .map(|(name, producer, blocked_by)| BodyStep {
                name,
                producer,
                blocked_by,
            })
            .collect()
    }

    #[napi]
    pub fn edit_step_settings(
        &self,
        step_id: String,
        changes: HashMap<String, String>,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let old_shapes = self.shown_shapes(shown);
        let mut model = self.model.clone();
        let report = model
            .edit_step_settings(&step_id, changes, &self.original, &old_shapes)
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// Renames a part or group and everything that names it; what was built is kept.
    #[napi]
    pub fn rename_body(
        &self,
        old: String,
        new: String,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let old_shapes = self.shown_shapes(shown);
        let mut model = self.model.clone();
        let report = model
            .rename_body(&old, &new, &self.original, &old_shapes)
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    #[napi]
    pub fn sketch_draft(&self, id: String) -> Result<String> {
        let draft = self.model.sketch_draft(&id).map_err(Error::from_reason)?;
        Ok(draft.to_string())
    }

    #[napi]
    pub fn solve_sketch(&self, recipe: String) -> Result<SketchSolution> {
        let value = serde_json::from_str(&recipe)
            .map_err(|_| Error::from_reason("The sketch could not be read."))?;
        let solution = self
            .model
            .solve_sketch_draft(&value)
            .map_err(Error::from_reason)?;
        Ok(SketchSolution {
            recipe: solution.recipe.to_string(),
            message: solution.message(),
            solved: solution.state != scad::sketch::State::Conflicting,
        })
    }

    #[napi]
    pub fn apply_sketch_draft(
        &self,
        request: SketchDraftRequest,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let recipe = serde_json::from_str(&request.recipe)
            .map_err(|_| Error::from_reason("The sketch could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .apply_sketch_draft(
                &request.id,
                request.creating,
                recipe,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    #[napi]
    pub fn apply_sketch_solid(
        &self,
        request: SketchSolidRequest,
        shown: Vec<ShownBody>,
    ) -> Result<OpenedProject> {
        let inputs = serde_json::from_str(&request.inputs)
            .map_err(|_| Error::from_reason("The sketch settings could not be read."))?;
        let mut model = self.model.clone();
        let report = model
            .apply_sketch_solid(
                &request.kind,
                &request.profiles,
                inputs,
                &self.original,
                &self.shown_shapes(shown),
            )
            .map_err(Error::from_reason)?;
        Ok(self.rebuilt_model(model, report))
    }

    /// The `.scad3` of this point of the session with its newest `undone` steps
    /// taken back: they stay in the file as its redo steps.
    #[napi]
    pub fn save(&self, undone: u32) -> Result<Buffer> {
        let mut model = self.model.clone();
        for _ in 0..undone {
            model.undo().map_err(Error::from_reason)?;
        }
        model
            .save(&self.original)
            .map(Buffer::from)
            .map_err(Error::from_reason)
    }
}

#[napi(object, object_to_js = false)]
pub struct MeasureSelection<'a> {
    pub shape: ClassInstance<'a, Shape>,
    pub face: Option<u32>,
    pub edge: Option<u32>,
    /// A vertex, by where it was picked: the body's nearest vertex is measured.
    pub point: Option<Vec<f64>>,
}

#[napi(object, object_from_js = false)]
pub struct Measurement {
    pub label: String,
    pub values: Vec<f64>,
    pub unit: String,
}

/// Rebuild named fits with this saved printer calibration (SimpleCAD 0.4's user profile JSON); none for the
/// shipped values.
#[napi]
pub fn set_calibration(profile: Option<String>) -> Result<()> {
    scad::rebuild::forget_failures();
    scad::calibration::set(profile.as_deref()).map_err(Error::from_reason)
}

/// SimpleCAD 0.4's calibration test print (pins and labelled plate) as STEP, each piece named, to import.
#[napi]
pub fn calibration_model() -> Result<Buffer> {
    let pieces = scad::calibration::test_print().map_err(Error::from_reason)?;
    let mut shapes = ffi::shapes_new();
    for (_, shape) in &pieces {
        ffi::shapes_push(shapes.pin_mut(), shape);
    }
    let names: Vec<String> = pieces.into_iter().map(|(name, _)| name).collect();
    ffi::write_named_step(&shapes, &names)
        .map(Buffer::from)
        .map_err(reason)
}

/// The B-rep half of the print check, for one body.
#[napi]
pub fn body_health(shape: &Shape, min_feature: f64) -> Result<BodyHealth> {
    Ok(BodyHealth {
        valid: occt::is_valid(&shape.inner).map_err(reason)?,
        open_edges: occt::open_edges(&shape.inner),
        solids: occt::solid_count(&shape.inner),
        thinnest_wall: scad::measure::thinnest_wall(&shape.inner).map_err(reason)?,
        short_edges: scad::measure::short_edges(&shape.inner, min_feature).map_err(reason)?,
    })
}

#[napi]
pub fn measure_shapes(picks: Vec<MeasureSelection>) -> Result<Vec<Measurement>> {
    let choices = picks
        .iter()
        .map(|pick| {
            let shape = &**pick.shape.inner;
            let choice = match (pick.face, pick.edge, &pick.point) {
                (Some(face), ..) => scad::measure::Pick::Face(face),
                (_, Some(edge), _) => scad::measure::Pick::Edge(edge),
                (_, _, Some(point)) if point.len() == 3 => {
                    let distance = |center: &[f64; 3]| {
                        (0..3).map(|i| (center[i] - point[i]).powi(2)).sum::<f64>()
                    };
                    let vertices = occt::vertex_fingerprints(shape).map_err(reason)?;
                    let nearest = (0..vertices.len())
                        .min_by(|&a, &b| {
                            distance(&vertices[a].center).total_cmp(&distance(&vertices[b].center))
                        })
                        .ok_or_else(|| Error::from_reason("This body has no vertices."))?;
                    scad::measure::Pick::Vertex(nearest as u32)
                }
                _ => scad::measure::Pick::Body,
            };
            Ok((shape, choice))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(scad::measure::measure(&choices)
        .map_err(reason)?
        .into_iter()
        .map(|reading| Measurement {
            label: reading.label.into(),
            values: reading.values,
            unit: reading.unit.into(),
        })
        .collect())
}

/// Every body of a `.scad3`, shown or hidden, as the Python app loads it.
#[napi]
pub fn open_project(data: Buffer) -> Result<OpenedProject> {
    scad::rebuild::forget_failures();
    let project = scad::project::read(&data).map_err(Error::from_reason)?;
    let saveable = Some(Project {
        model: scad::document::Model::open(&project),
        original: Arc::new(data.to_vec()),
        signatures: None,
    });
    let mut notes = project.notes;
    let bodies = project
        .bodies
        .into_iter()
        .map(|body| {
            let shape = body.brep.and_then(|brep| {
                // Read through the rebuilds' cache: an Undo of a step saved in the file then gets back this very
                // geometry, which the window shows by moving this display instead of meshing it again.
                let base = match &body.sha {
                    Some(sha) => scad::rebuild::shared_brep(sha, &brep),
                    None => ffi::read_brep(&brep).ok().map(Rc::new),
                };
                let shape = base.and_then(|base| match &body.location {
                    Some(matrix) => ffi::located(&base, matrix).ok().map(Rc::new),
                    None => Some(base),
                });
                if shape.is_none() {
                    notes.push(format!(
                        "\"{}\" could not be read from this file.",
                        body.name
                    ));
                }
                shape.map(|inner| Shape { inner })
            });
            OpenedBody {
                id: Some(body.id),
                name: body.name,
                visible: body.visible,
                shape,
            }
        })
        .collect();
    Ok(OpenedProject {
        bodies,
        notes,
        step_note: None,
        project: saveable,
    })
}

/// A new project, with nothing in it.
#[napi]
pub fn new_project() -> Result<OpenedProject> {
    scad::rebuild::forget_failures();
    Ok(OpenedProject {
        bodies: vec![],
        notes: vec![],
        step_note: None,
        project: Some(Project {
            model: scad::document::Model::empty(),
            original: Arc::new(Vec::new()),
            signatures: None,
        }),
    })
}

/// A project holding the 40 × 30 × 20 box SimpleCAD up to 0.6 started with. For tests, which the engine process
/// gives it to only when started with `SIMPLECAD_STARTER_BOX=1`.
#[napi]
pub fn starter_project() -> Result<OpenedProject> {
    let shape = ffi::make_box(40.0, 30.0, 20.0).map_err(reason)?;
    let brep = ffi::write_brep(&shape).map_err(reason)?;
    let mut project = new_project()?;
    project.bodies = vec![OpenedBody {
        id: None,
        name: "Box".into(),
        visible: true,
        shape: Some(Shape::new(shape)),
    }];
    project.project = Some(Project {
        model: scad::document::Model::new_box(brep).map_err(Error::from_reason)?,
        original: Arc::new(Vec::new()),
        signatures: None,
    });
    Ok(project)
}

/// Crashes the engine process for real, so the isolation can be drilled.
#[napi]
pub fn crash() {
    ffi::crash();
}
