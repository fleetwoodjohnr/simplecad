//! The OCCT operations SimpleCAD's engine uses, at the level of operations
//! rather than classes: a shape goes in, a shape or plain data comes out.
//!
//! OCCT 8's `Standard_Failure` derives from `std::exception`, so cxx turns every
//! OCCT exception thrown inside a `Result`-returning call into an `Err` holding
//! its message. A segfault is not an exception and cannot be caught here; the
//! app runs the engine in its own process for that reason.

#[cxx::bridge(namespace = "simplecad")]
pub mod ffi {
    /// Resolved dimensions in mm. Only the fields used by the selected shape are set.
    #[derive(Default)]
    pub struct Ornament {
        pub width: f64,
        pub length: f64,
        pub border: f64,
        pub thickness: f64,
        pub relief: f64,
        pub recess: f64,
        pub diameter: f64,
        pub foot: f64,
        pub repeats: u32,
        pub across: u32,
    }

    /// A body's display mesh. Vertices are not shared between faces, so each
    /// face keeps its own normals and can be highlighted on its own.
    ///
    /// Faces and edges are numbered as OCCT's `TopExp::MapShapes` numbers
    /// them, from 0: the same order the topological naming's `index_hint` uses.
    #[derive(Debug, Default)]
    pub struct MeshBuffers {
        /// x, y, z per vertex.
        pub positions: Vec<f32>,
        /// Unit normal per vertex, outward from the solid.
        pub normals: Vec<f32>,
        /// Three vertex indices per triangle, counter-clockwise seen from outside.
        pub indices: Vec<u32>,
        /// Face `i` owns triangles `face_tri_start[i]..face_tri_start[i + 1]`.
        pub face_tri_start: Vec<u32>,
        /// x, y, z per point of every edge polyline, end to end.
        pub edge_points: Vec<f32>,
        /// Edge `i` owns points `edge_start[i]..edge_start[i + 1]`.
        pub edge_start: Vec<u32>,
    }

    /// One face of a shape, in `TopExp::MapShapes` order like the mesh's faces.
    #[derive(Debug, Default, Clone, Copy)]
    pub struct FaceData {
        /// Only a planar face can be pushed or pulled.
        pub planar: bool,
        /// Centre of mass of the face.
        pub center: [f64; 3],
        /// Outward unit normal of a planar face; zero for a curved one.
        pub normal: [f64; 3],
        /// mm².
        pub area: f64,
    }

    /// A face as the Python app's topological naming describes it
    /// (`naming._face_fingerprint`): what survives small edits.
    #[derive(Debug, Default, Clone)]
    pub struct FaceFingerprint {
        /// plane, cylinder, cone, sphere, torus, bezier, bspline or surface.
        pub geometry: String,
        /// Area, mm².
        pub measure: f64,
        pub center: [f64; 3],
        /// The surface axis, outward for the face's orientation (planes:
        /// without the left-handed correction `faces` applies, as Python does).
        pub has_direction: bool,
        pub direction: [f64; 3],
        pub has_radius: bool,
        pub radius: f64,
    }

    /// Edge geometry and the surfaces meeting at it, for saved edge references.
    pub struct EdgeFingerprint {
        pub curve: FaceFingerprint,
        pub neighbours: Vec<FaceFingerprint>,
    }

    /// A hinge's picked edge: straight or not, its ends, and the faces either side (`faces` indices).
    pub struct HingeEdge {
        pub straight: bool,
        pub start: [f64; 3],
        pub end: [f64; 3],
        pub faces: Vec<u32>,
    }

    pub struct EdgeAxis {
        pub origin: [f64; 3],
        pub direction: [f64; 3],
    }

    pub struct EdgeFinishSpec {
        pub index: u32,
        pub first: f64,
        pub mode: u8,
        pub second: f64,
        pub side: i32,
        pub flip: bool,
    }

    pub struct SplitParts {
        pub below: UniquePtr<Shape>,
        pub above: UniquePtr<Shape>,
    }

    pub struct ImportedBody {
        pub name: String,
        pub shape: UniquePtr<Shape>,
        pub note: String,
    }

    pub struct MeshImport {
        pub shape: UniquePtr<Shape>,
        pub open_components: u32,
    }

    pub struct TextCharacter {
        pub code: u32,
        pub space: bool,
    }

    pub struct TextSpec {
        pub height: f64,
        pub depth: f64,
        pub offset_x: f64,
        pub offset_y: f64,
        pub rotation: f64,
        pub raised: bool,
        /// Turned about its own middle; saved text from before 0.13 turns about its first letter's foot.
        pub about_middle: bool,
    }

    pub struct TextureSpec {
        pub size: f64,
        pub spacing: f64,
        pub depth: f64,
        pub rotation: f64,
        pub offset_u: f64,
        pub offset_v: f64,
        pub edge_clearance: f64,
        pub hole_clearance: f64,
        pub text_clearance: f64,
        pub other_clearance: f64,
    }

    pub struct TextureRegion {
        /// Interleaved U, V polygon vertices in the selected face frame.
        pub outline: Vec<f64>,
    }

    /// A screw's sizes (`style` 4); zero for the other joints.
    #[derive(Debug, Default, Clone, Copy)]
    pub struct ScrewSpec {
        pub diameter: f64,
        /// The clearance hole through the first part.
        pub bore: f64,
        /// The self-tapping pilot hole in the second.
        pub pilot: f64,
        /// The recess for the head on the first part's far side: its diameter and depth (0: no recess).
        pub head: f64,
        pub recess: f64,
        /// The screw's length; 0 takes the shortest standard one that holds.
        pub length: f64,
    }

    pub struct ClipSpec {
        pub arm_width: f64,
        pub slot: f64,
        pub thickness: f64,
        pub engagement: f64,
        pub bridge: f64,
        pub barb: f64,
        pub removal_angle: f64,
        pub clearance: f64,
        pub depth_clearance: f64,
        pub lead_in: f64,
        pub min_wall: f64,
        /// 0: printed connector, 1: snap tab, 2: tab & slot (SimpleCAD 0.4's joint styles).
        pub style: u8,
        /// The tab & slot key and its detent bumps; unused by the other styles.
        pub key_width: f64,
        pub key_thickness: f64,
        pub key_length: f64,
        pub bump: f64,
        pub screw: ScrewSpec,
    }

    pub struct ClipPlacementSpec {
        pub count: u32,
        pub spacing: f64,
        pub edge_offset: f64,
        pub shift: f64,
        pub rotation: f64,
        pub male_on_a: bool,
        /// Rate every spot instead of refusing: one that won't fit is left uncut. Only for previews.
        pub survey: bool,
    }

    /// SimpleCAD 0.4's sliding joints (`slides.py`): rails on one part, channels on the other.
    pub struct SlideSpec {
        /// 0: dovetail, 1: T-rail, 2: tongue & groove.
        pub style: u8,
        pub width: f64,
        pub height: f64,
        pub angle: f64,
        pub clearance: f64,
        pub depth_clearance: f64,
        pub lead_in: f64,
        pub min_wall: f64,
        pub lip: f64,
        pub stop: bool,
        /// Below zero: sized from the channel's clearance.
        pub detent: f64,
        pub rails: u32,
        /// 0: the whole shared length.
        pub rail_length: f64,
        pub edge_offset: f64,
        /// 0..3: +u, -u, +v, -v of face B's frame; 4: chosen from the seam.
        pub insertion: u8,
        /// 0: automatic, 1: cut into the part, 2: raised on its face.
        pub female_mode: u8,
        pub male_on_a: bool,
        /// A deepened groove keeps its flanks parallel to the rail's, so a dovetail has its clearance all the way
        /// up. Off for steps saved without it, which keep 0.4's groove.
        pub parallel_flanks: bool,
        /// Part A was seated on B: a raised channel then moves it the rail's height back.
        pub seated: bool,
    }

    pub struct SlideOutput {
        pub first: UniquePtr<Shape>,
        pub second: UniquePtr<Shape>,
        pub rails: u32,
        pub raised: bool,
        /// The slide direction used, as `SlideSpec::insertion`.
        pub insertion: u8,
        /// How part A moves to come apart, and how far.
        pub exit_a: [f64; 3],
        pub travel: f64,
        pub engagement: f64,
        pub detent: f64,
        pub warnings: Vec<String>,
    }

    /// SimpleCAD 0.4's face patterns (`arrange_on_face`): the pattern, the usable region, and how bodies stand.
    pub struct ArrangeSpec {
        /// grid, linear, radial, staggered, packed or custom.
        pub pattern: String,
        pub fixed: bool,
        pub gap: f64,
        pub gap_y: f64,
        pub has_gap_y: bool,
        /// Degrees from +U.
        pub direction: f64,
        pub align: String,
        /// 0: chosen.
        pub rows: i32,
        pub columns: i32,
        pub fill_columns: bool,
        pub evenly: bool,
        pub rotation: f64,
        pub auto_rotate: bool,
        pub radius: f64,
        pub start_angle: f64,
        pub face_center: bool,
        pub contain: bool,
        pub manual: bool,
        pub margin: f64,
        /// Left, right, top and bottom, for a manual boundary.
        pub insets: [f64; 4],
        pub avoid_holes: bool,
        pub avoid_bodies: bool,
        pub orient: bool,
        pub standoff: f64,
        /// Along U, V and the normal, after planning.
        pub offset: [f64; 3],
        pub suggest: bool,
        /// A flat target's `reference_frame`: centre, U, V, normal.
        pub frame: [f64; 12],
    }

    /// A suggested change that would fit: what to say, and the settings it changes.
    pub struct ArrangeOffer {
        pub label: String,
        pub keys: Vec<String>,
        pub values: Vec<String>,
    }

    pub struct ArrangeOutput {
        /// The input index of each body, in the order the pattern placed them.
        pub order: Vec<u32>,
        /// The bodies moved, in that order.
        pub shapes: Vec<ImportedBody>,
        /// (slot, 0 outside / 1 overlap / 2 close, the other slot or -1), flattened.
        pub problems: Vec<i32>,
        pub gap: f64,
        pub rows: i32,
        pub columns: i32,
        pub radius: f64,
        /// U, V and the normal at the face's middle.
        pub axes: [f64; 9],
        /// Slots whose body had no flat face to stand on.
        pub unseated: Vec<u32>,
        pub offers: Vec<ArrangeOffer>,
        /// The usable region's rings, just above the face: x, y, z of each point, each ring closed.
        pub boundary: Vec<f64>,
        /// How many points each ring has.
        pub boundary_rings: Vec<u32>,
    }

    /// Faces `a` of the first list and `b` of the second that touch, and the area they share.
    #[derive(Debug, Clone, Copy)]
    pub struct ContactPair {
        pub a: u32,
        pub b: u32,
        pub area: f64,
    }

    /// Where a joint went on the target face, for placing them by hand: its point in the model, the way its
    /// footprint's first side runs, and how it rates: 0 fine, 1 thin walls, 2 won't fit (`why`).
    pub struct JointSpot {
        pub at: [f64; 3],
        pub along: [f64; 3],
        pub rating: u8,
        pub why: String,
    }

    pub struct ClipOutput {
        pub first: UniquePtr<Shape>,
        pub second: UniquePtr<Shape>,
        pub connectors: Vec<ImportedBody>,
        /// How many joints were placed (snap tabs and keys make no separate bodies).
        pub placed: u32,
        /// The one screw length a screw joint was drilled for, mm; 0 for other joints.
        pub screw_length: f64,
        /// A hook joint's: the way the hooked part slides home against the other, and how far, mm.
        pub slide_x: f64,
        pub slide_y: f64,
        pub slide_z: f64,
        pub travel: f64,
        /// Every joint's spot, the footprint each takes, and how deep the joint reaches, mm.
        pub spots: Vec<JointSpot>,
        /// The corners of the area the two faces share, x, y and z of each.
        pub seam: Vec<f64>,
        pub footprint_x: f64,
        pub footprint_y: f64,
        pub depth: f64,
    }

    pub struct TextResult {
        pub shape: UniquePtr<Shape>,
        pub font: String,
        /// The letters' middle, from the first one's foot.
        pub middle: [f64; 2],
    }

    pub struct TextFont {
        pub path: String,
        pub name: String,
    }

    pub struct HoleCut {
        pub position: [f64; 3],
        pub inward: [f64; 3],
        pub diameter: f64,
        pub depth: f64,
        pub cap_diameter: f64,
        pub cap_depth: f64,
        pub tapered: bool,
    }

    /// A face as `detect.analyse_plane` and `align.planar_frame` read it.
    #[derive(Debug, Default, Clone, Copy)]
    pub struct PlaneFrame {
        /// False for a face that is not planar; the rest is then zero.
        pub planar: bool,
        pub center: [f64; 3],
        /// Outward unit normal.
        pub normal: [f64; 3],
        pub area: f64,
        /// The plane's own position: origin, X and Y directions.
        pub origin: [f64; 3],
        pub x_dir: [f64; 3],
        pub y_dir: [f64; 3],
        /// `BRepTools::UVBounds`: umin, umax, vmin, vmax.
        pub uv: [f64; 4],
    }

    #[derive(Debug, Clone, Copy)]
    pub enum SnapType {
        Corner,
        Midpoint,
        /// The centre of a circle or arc, an ellipse or a sphere.
        Center,
        Axis,
        /// A straight edge, from `point` to `end`: where two parts' straight edges cross is found from these.
        Line,
    }

    /// A point to snap to, from the exact geometry.
    #[derive(Debug, Clone, Copy)]
    pub struct SnapData {
        pub kind: SnapType,
        pub point: [f64; 3],
        /// An axis's far end; otherwise `point` again.
        pub end: [f64; 3],
        /// A circle's, sphere's or cylinder's; otherwise zero.
        pub radius: f64,
        /// The face or edge it came from, in `TopExp::MapShapes` order; -1 for neither.
        pub face: i32,
        pub edge: i32,
    }

    /// A face as `detect.analyse_cylinder` reads it.
    #[derive(Debug, Default, Clone, Copy)]
    pub struct CylinderData {
        /// False for a face that is not cylindrical; the rest is then zero.
        pub cylindrical: bool,
        pub radius: f64,
        /// A point on the axis, at the face's low end.
        pub origin: [f64; 3],
        pub direction: [f64; 3],
        pub length: f64,
        /// How far round the axis it goes, in radians.
        pub around: f64,
        /// A hole rather than a shaft.
        pub internal: bool,
        /// The surface's own zero direction around the axis, which turns with the part.
        pub x_direction: [f64; 3],
    }

    pub struct SketchPlane {
        pub origin: [f64; 3],
        pub x_axis: [f64; 3],
        pub normal: [f64; 3],
    }

    pub enum SketchCurve {
        Line,
        Circle,
        Arc,
        Ellipse,
        Spline,
    }

    pub struct SketchEdge {
        pub curve: SketchCurve,
        pub points: Vec<f64>,
        pub parameters: [f64; 3],
    }

    pub struct SketchProfile {
        pub plane: SketchPlane,
        pub edges: Vec<SketchEdge>,
    }

    pub struct SketchAxis {
        pub origin: [f64; 3],
        pub direction: [f64; 3],
    }

    unsafe extern "C++" {
        include!("shim.hpp");

        /// An OCCT shape: a `TopoDS_Shape`, owned.
        type Shape;

        fn extrude_sketch(
            profile: &SketchProfile,
            distance: f64,
            symmetric: bool,
        ) -> Result<UniquePtr<Shape>>;
        fn revolve_sketch(
            profile: &SketchProfile,
            axis: &SketchAxis,
            radians: f64,
        ) -> Result<UniquePtr<Shape>>;
        fn sweep_sketch(
            profile: &SketchProfile,
            path: &SketchProfile,
            keep_orientation: bool,
            contact: bool,
        ) -> Result<UniquePtr<Shape>>;
        fn loft_sketches(sections: &[SketchProfile], ruled: bool) -> Result<UniquePtr<Shape>>;
        fn sketch_path_offsets(path: &SketchProfile, count: u32) -> Result<Vec<f64>>;
        fn ornament(kind: &str, settings: &Ornament) -> Result<UniquePtr<Shape>>;
        fn make_box(dx: f64, dy: f64, dz: f64) -> Result<UniquePtr<Shape>>;
        /// Text's own axes on `plane`, X then Y: offsets are measured along them from its centre.
        fn text_axes(plane: &PlaneFrame) -> Vec<f64>;
        /// The flat letters alone, their middle at the origin.
        fn text_letters(
            text: &[TextCharacter],
            fonts: &[TextFont],
            family: &str,
            height: f64,
        ) -> Result<TextResult>;
        fn face_text(
            body: &Shape,
            plane: &PlaneFrame,
            text: &[TextCharacter],
            fonts: &[TextFont],
            family: &str,
            settings: &TextSpec,
        ) -> Result<TextResult>;
        fn face_texture(
            body: &Shape,
            face: &Shape,
            pattern: &str,
            mode: &str,
            settings: &TextureSpec,
            text_regions: &[TextureRegion],
        ) -> Result<UniquePtr<Shape>>;
        fn section_cutter(
            face: &Shape,
            normal: &[f64],
            boundary: f64,
            depth: f64,
        ) -> Result<UniquePtr<Shape>>;
        /// Touching flat faces of two parts' face lists, the largest shared area first.
        fn contact_pairs(first: &Shapes, second: &Shapes) -> Result<Vec<ContactPair>>;
        fn clip_connectors(
            body_a: &Shape,
            body_b: &Shape,
            face_a: &Shape,
            face_b: &Shape,
            clip: &ClipSpec,
            placement: &ClipPlacementSpec,
            manual_points: &[f64],
        ) -> Result<ClipOutput>;
        /// SimpleCAD 0.4's version-1 clips: sockets cut in both parts at `points` (u, v pairs in
        /// `frame`: centre, X, Y and normal of face B, then the clips' turn in degrees), a connector in each.
        fn clip_legacy(
            body_a: &Shape,
            body_b: &Shape,
            face_a: &Shape,
            face_b: &Shape,
            clip: &ClipSpec,
            frame: &[f64],
            points: &[f64],
        ) -> Result<ClipOutput>;
        /// The printer's build plate as a face at z = 0, `x` by `y` mm (`arrange.plate_face`).
        fn plate_face(x: f64, y: f64) -> Result<UniquePtr<Shape>>;
        /// Bodies laid out on a flat or cylindrical face; `supports` is each body's face to stand on, or -1.
        fn arrange_face(
            items: &Shapes,
            supports: &[i32],
            target: &Shape,
            edges: &Shapes,
            others: &Shapes,
            spec: &ArrangeSpec,
        ) -> Result<ArrangeOutput>;
        fn clip_slides(
            body_a: &Shape,
            body_b: &Shape,
            face_a: &Shape,
            face_b: &Shape,
            spec: &SlideSpec,
        ) -> Result<SlideOutput>;
        fn make_cylinder(radius: f64, height: f64) -> Result<UniquePtr<Shape>>;
        /// Sweep the closed radial/axial profile along a cylindrical helix.
        fn sweep_thread_tooth(
            radius: f64,
            pitch: f64,
            length: f64,
            left_hand: bool,
            profile: &[f64],
        ) -> Result<UniquePtr<Shape>>;
        fn make_sphere(radius: f64) -> Result<UniquePtr<Shape>>;
        fn make_cone(bottom: f64, top: f64, height: f64) -> Result<UniquePtr<Shape>>;
        fn make_torus(major: f64, minor: f64) -> Result<UniquePtr<Shape>>;
        fn make_wedge(dx: f64, dy: f64, dz: f64, top: f64) -> Result<UniquePtr<Shape>>;
        fn polygon_profile(points: &[f64], height: f64) -> Result<UniquePtr<Shape>>;
        fn oval(width: f64, depth: f64, height: f64) -> Result<UniquePtr<Shape>>;
        fn pill(width: f64, depth: f64, height: f64) -> Result<UniquePtr<Shape>>;
        /// A solid through rounded rectangles centred on Z, each `[width, depth, corner radius, z]`, with straight
        /// sides between them: a box with rounded corners from two alike, or a stepped foot from several.
        fn rounded_loft(sections: &[f64]) -> Result<UniquePtr<Shape>>;
        /// `block` with every tool cut from it, without a boolean: a hundred pockets in milliseconds. Each tool must open
        /// through the inside of a level face of `block`, its own end flush with it, and touch nothing else of `block` or
        /// of the other tools. One that opens nowhere is refused; whether the rest holds is the caller's to know.
        fn sink_pockets(block: &Shape, tools: &Shapes) -> Result<UniquePtr<Shape>>;
        fn crescent(size: f64, height: f64, thickness: f64) -> Result<UniquePtr<Shape>>;
        /// A pipe: a cylinder with a concentric bore, cut as the Python app cuts it.
        fn make_tube(outer: f64, inner: f64, height: f64) -> Result<UniquePtr<Shape>>;
        /// A primitive's placement: `[x, y, z, rx, ry, rz]`, the turns in degrees
        /// about the world X, Y and Z axes after the move, geometry copied.
        fn place(shape: &Shape, placement: &[f64]) -> Result<UniquePtr<Shape>>;
        /// `MoveFeature`: `[dx, dy, dz, rx, ry, rz, pivot x, y, z, xyz order (1/0),
        /// has axis (1/0), axis x, y, z, angle]`, turns in degrees, applied as a
        /// placement (geometry shared), as the Python app moves a body.
        fn move_shape(shape: &Shape, placement: &[f64]) -> Result<UniquePtr<Shape>>;
        fn scale_shape(
            shape: &Shape,
            pivot: &[f64],
            factors: &[f64],
            uniform: bool,
        ) -> Result<UniquePtr<Shape>>;
        /// `ShellFeature`'s thick solid with faces `faces` opened, inward by
        /// `thickness`; the error "unusable" when OCCT gives no hollow body.
        fn shell(shape: &Shape, faces: &[u32], thickness: f64) -> Result<UniquePtr<Shape>>;
        fn fuse(a: &Shape, b: &Shape) -> Result<UniquePtr<Shape>>;
        /// Merge the coplanar faces and collinear edges a boolean leaves.
        fn unify(shape: &Shape) -> Result<UniquePtr<Shape>>;
        /// OCCT's text B-Rep format, as `.scad3` files store it.
        fn read_brep(bytes: &[u8]) -> Result<UniquePtr<Shape>>;
        fn write_brep(shape: &Shape) -> Result<Vec<u8>>;
        /// Read independently editable solids or shells, in STEP root order, in mm.
        fn read_step(bytes: &[u8], fallback_name: &str) -> Result<Vec<ImportedBody>>;
        fn read_iges_file(path: &str, fallback_name: &str) -> Result<Vec<ImportedBody>>;
        fn read_brep_parts(bytes: &[u8], fallback_name: &str) -> Result<Vec<ImportedBody>>;
        /// Component boundaries are offsets into the indexed triangle list.
        /// An empty boundary list keeps the tessellation as display geometry.
        fn import_mesh(points: &[f64], triangles: &[u32], boundaries: &[u32])
        -> Result<MeshImport>;
        /// Write one analytic STEP transfer root per object in order, as AP214 in mm.
        fn write_step(shapes: &Shapes) -> Result<Vec<u8>>;
        /// `write_step` with each shape's product, and so its imported body, named.
        fn write_named_step(shapes: &Shapes, names: &[String]) -> Result<Vec<u8>>;
        /// The shape placed by a 3×4 matrix, row by row (`Shape.Located`, as
        /// the Python app places a cached "located" output).
        fn located(shape: &Shape, matrix: &[f64]) -> Result<UniquePtr<Shape>>;
        /// The geometry shared with every moved copy of the shape, and its orientation, as one number.
        fn shape_partner(shape: &Shape) -> u64;
        /// The shape's location, its 3×4 matrix row by row.
        fn shape_location(shape: &Shape) -> Vec<f64>;
        fn volume(shape: &Shape) -> f64;
        fn surface_area(shape: &Shape) -> Result<f64>;
        fn volume_center(shape: &Shape) -> Result<Vec<f64>>;
        /// A part that is only triangles, with no surface behind them: a large mesh import.
        fn is_display_only(shape: &Shape) -> bool;
        fn minimum_distance(first: &Shape, second: &Shape) -> Result<f64>;
        fn solid_count(shape: &Shape) -> u32;
        /// Edges on only one face: holes in the surface.
        fn open_edges(shape: &Shape) -> u32;
        fn hinge_edge(shape: &Shape, edge: u32) -> Result<HingeEdge>;
        /// The faces that share an edge with `face`, each once.
        fn neighbour_faces(shape: &Shape, face: u32) -> Result<Vec<u32>>;
        /// Local coordinates to the frame at `origin` with Z along `z_dir` and X along `x_dir`.
        fn trsf_displacement(
            origin: &[f64],
            z_dir: &[f64],
            x_dir: &[f64],
        ) -> Result<UniquePtr<Trsf>>;
        /// The volume two solids share; 0 when they only touch or stand apart.
        fn common_volume(first: &Shape, second: &Shape) -> Result<f64>;
        /// A cylinder standing on `origin` along `direction` (`gp_Ax2(origin, direction)`).
        fn make_cylinder_on(
            origin: &[f64],
            direction: &[f64],
            radius: f64,
            height: f64,
        ) -> Result<UniquePtr<Shape>>;
        /// A flat face's outline, then the openings in it, the largest first: the area inside each.
        fn outline_areas(shape: &Shape, face: u32) -> Result<Vec<f64>>;
        /// What is inside outline `ring` of a flat face, `grow` mm larger all round, as a solid between two heights
        /// along the face's normal.
        fn outline_prism(
            shape: &Shape,
            face: u32,
            ring: u32,
            grow: f64,
            from: f64,
            to: f64,
        ) -> Result<UniquePtr<Shape>>;
        /// The box between two corners.
        fn make_box_between(first: &[f64], second: &[f64]) -> Result<UniquePtr<Shape>>;
        /// Faces as `TopExp_Explorer` visits them, a face used twice counted
        /// twice: how the Python app's project comparison counts.
        fn face_occurrences(shape: &Shape) -> u32;
        /// `BRepCheck_Analyzer`'s verdict.
        fn is_valid(shape: &Shape) -> Result<bool>;
        /// The optimal bounding box: min x, y, z then max x, y, z.
        fn bounds(shape: &Shape) -> Result<Vec<f64>>;
        fn faces(shape: &Shape) -> Result<Vec<FaceData>>;
        /// Face `face` (a `faces` index) as the naming fingerprints it.
        fn face_fingerprint(shape: &Shape, face: u32) -> Result<FaceFingerprint>;
        /// Every face as `face_fingerprint` names it, in one pass.
        fn face_fingerprints(shape: &Shape) -> Result<Vec<FaceFingerprint>>;
        fn edge_fingerprints(shape: &Shape) -> Result<Vec<EdgeFingerprint>>;
        /// Origin and direction of a straight edge in the naming index order.
        fn edge_axis(shape: &Shape, index: u32) -> Result<EdgeAxis>;
        fn vertex_fingerprints(shape: &Shape) -> Result<Vec<FaceFingerprint>>;
        fn finish_edge_specs(
            shape: &Shape,
            specs: &[EdgeFinishSpec],
            fillet: bool,
        ) -> Result<UniquePtr<Shape>>;
        fn finish_edges(
            shape: &Shape,
            indices: &[u32],
            size: f64,
            fillet: bool,
        ) -> Result<UniquePtr<Shape>>;
        /// Move planar face `face` (a `faces` index) `distance` mm along its
        /// outward normal, taking its recesses and bosses with it. The same
        /// operation, and the same messages, as the Python engine's
        /// `PushPullFeature`.
        fn push_pull(shape: &Shape, face: u32, distance: f64) -> Result<UniquePtr<Shape>>;
        fn resize_round(shape: &Shape, face: u32, delta: f64) -> Result<UniquePtr<Shape>>;
        fn split_solid(shape: &Shape, point: &[f64], normal: &[f64]) -> Result<SplitParts>;
        fn hole_cut(shape: &Shape, cut: &HoleCut) -> Result<UniquePtr<Shape>>;
        fn first_ray_hit(shape: &Shape, position: &[f64], inward: &[f64]) -> Result<f64>;
        /// Mesh with an absolute chord `deflection` (mm) and `angle` (radians).
        fn mesh(shape: &Shape, deflection: f64, angle: f64) -> Result<MeshBuffers>;
        /// A `gp_Trsf`, composed in C++ as OCP composes it.
        type Trsf;
        fn trsf_identity() -> UniquePtr<Trsf>;
        fn trsf_mirror(origin: &[f64], normal: &[f64]) -> Result<UniquePtr<Trsf>>;
        /// A turn of `angle` radians about the axis through `pivot`.
        fn trsf_rotation(pivot: &[f64], axis: &[f64], angle: f64) -> Result<UniquePtr<Trsf>>;
        fn trsf_translation(by: &[f64]) -> UniquePtr<Trsf>;
        fn trsf_axis_frame(origin: &[f64], normal: &[f64]) -> Result<UniquePtr<Trsf>>;
        /// `a.Multiplied(b)`: `b`, then `a`.
        fn trsf_multiplied(a: &Trsf, b: &Trsf) -> UniquePtr<Trsf>;
        fn trsf_point(trsf: &Trsf, point: &[f64]) -> Vec<f64>;
        /// The 3×4 matrix, row by row.
        fn trsf_values(trsf: &Trsf) -> Vec<f64>;
        /// `occ.transformed`: geometry copied, or only relocated.
        fn transform_shape(shape: &Shape, trsf: &Trsf, copy: bool) -> Result<UniquePtr<Shape>>;
        /// Face `face` (a `faces` index) on its own.
        fn sub_face(shape: &Shape, face: u32) -> Result<UniquePtr<Shape>>;
        fn sub_edge(shape: &Shape, edge: u32) -> Result<UniquePtr<Shape>>;
        fn sub_vertex(shape: &Shape, vertex: u32) -> Result<UniquePtr<Shape>>;
        /// Sends OCCT's own messages to stderr, so a tool's stdout stays its data.
        fn messages_to_stderr();
        fn plane_frame(face: &Shape) -> Result<PlaneFrame>;
        fn cylinder_data(face: &Shape) -> Result<CylinderData>;
        /// `cylinder_data` of every face, in order: asked for one by one, each would walk the whole shape.
        fn cylinders(shape: &Shape) -> Result<Vec<CylinderData>>;
        /// A shape's corners, edge midpoints (none on a full ring), circle, arc and sphere centres and cylinders'
        /// axes. Flat faces' centres are in `faces`, which every shown part has already.
        fn snap_data(shape: &Shape) -> Result<Vec<SnapData>>;
        /// The point of `shape` (a face or an edge) nearest `point`, exactly.
        fn closest_point(shape: &Shape, point: &[f64]) -> Result<Vec<f64>>;
        /// `align._x_extent`: the X range of the exact optimal bounding box.
        fn x_extent(shape: &Shape) -> Result<Vec<f64>>;
        /// Shapes passed together, in order: a boolean's tools.
        type Shapes;
        fn shapes_new() -> UniquePtr<Shapes>;
        fn shapes_push(shapes: Pin<&mut Shapes>, shape: &Shape);
        /// Every face of `shape`, in order.
        fn sub_faces(shape: &Shape) -> Result<UniquePtr<Shapes>>;
        fn shapes_compound(shapes: &Shapes) -> UniquePtr<Shape>;
        fn fuse_copies(shape: &Shape, copies: &Shapes) -> Result<UniquePtr<Shape>>;
        fn draft_angle(
            shape: &Shape,
            faces: &[u32],
            origin: &[f64],
            pull: &[f64],
            radians: f64,
        ) -> Result<UniquePtr<Shape>>;
        /// `BooleanFeature`'s boolean: join (0), cut (1) or intersect (2) of
        /// `target` with `tools`, with an optional fuzzy value.
        fn combine(
            operation: u8,
            target: &Shape,
            tools: &Shapes,
            fuzzy: f64,
        ) -> Result<UniquePtr<Shape>>;
        /// The distinct solids in a shape (`_join_solids`).
        fn distinct_solids(shape: &Shape) -> u32;
        /// `_join_bridge_gap`: the tolerance that connects every solid, 0 when they
        /// touch, or -1 when one is more than 0.2 mm from the rest.
        fn join_bridge_gap(shape: &Shape) -> f64;
        /// Dereferences null on purpose, so the crash isolation can be drilled.
        fn crash();
    }
}

pub use cxx::{Exception, UniquePtr};
pub use ffi::*;

// A shape is plain data with no thread affinity; OCCT's handles are
// atomically reference counted.
unsafe impl Send for ffi::Shape {}
unsafe impl Sync for ffi::Shape {}
unsafe impl Send for ffi::Trsf {}
unsafe impl Send for ffi::Shapes {}
unsafe impl Sync for ffi::Trsf {}

#[cfg(test)]
mod tests {
    use super::ffi;

    #[test]
    fn a_box_has_its_volume_and_survives_brep_round_trip() {
        let shape = ffi::make_box(10.0, 20.0, 30.0).unwrap();
        assert!((ffi::volume(&shape) - 6000.0).abs() < 1e-9);
        let bytes = ffi::write_brep(&shape).unwrap();
        // OCCT 8 starts the stream with a newline; files the Python app saved read the same.
        assert!(bytes.trim_ascii_start().starts_with(b"CASCADE Topology"));
        let back = ffi::read_brep(&bytes).unwrap();
        assert!((ffi::volume(&back) - 6000.0).abs() < 1e-9);
    }

    #[test]
    fn step_round_trip_preserves_body_order_size_and_placement() {
        let first = ffi::make_box(10.0, 20.0, 30.0).unwrap();
        let box_at_origin = ffi::make_box(4.0, 5.0, 6.0).unwrap();
        let second = ffi::place(&box_at_origin, &[50.0, 0.0, 0.0, 0.0, 0.0, 0.0]).unwrap();
        let mut shapes = ffi::shapes_new();
        ffi::shapes_push(shapes.pin_mut(), &first);
        ffi::shapes_push(shapes.pin_mut(), &second);

        let bytes = ffi::write_step(&shapes).unwrap();
        assert!(bytes.starts_with(b"ISO-10303-21;"));
        let bodies = ffi::read_step(&bytes, "Assembly").unwrap();

        assert_eq!(bodies.len(), 2);
        for (body, (source, name)) in bodies
            .iter()
            .zip([(&first, "Assembly 1"), (&second, "Assembly 2")])
        {
            assert_eq!(body.name, name);
            assert!((ffi::volume(&body.shape) - ffi::volume(source)).abs() < 1e-6);
            for (actual, expected) in ffi::bounds(&body.shape)
                .unwrap()
                .into_iter()
                .zip(ffi::bounds(source).unwrap())
            {
                assert!((actual - expected).abs() < 1e-6);
            }
        }
    }

    #[test]
    fn fuse_then_unify_leaves_one_face_per_side() {
        let a = ffi::make_box(10.0, 10.0, 10.0).unwrap();
        let moved = ffi::read_brep(&ffi::write_brep(&a).unwrap()).unwrap();
        let fused = ffi::fuse(&a, &moved).unwrap();
        let tidy = ffi::unify(&fused).unwrap();
        assert!((ffi::volume(&tidy) - 1000.0).abs() < 1e-9);
        assert_eq!(
            ffi::mesh(&tidy, 0.05, 0.35).unwrap().face_tri_start.len(),
            7
        );
    }

    #[test]
    fn a_box_meshes_as_six_faces_twelve_triangles_twelve_edges() {
        let shape = ffi::make_box(10.0, 20.0, 30.0).unwrap();
        let mesh = ffi::mesh(&shape, 0.05, 0.35).unwrap();
        assert_eq!(mesh.face_tri_start.len(), 7);
        assert_eq!(*mesh.face_tri_start.last().unwrap(), 12);
        assert_eq!(mesh.indices.len(), 36);
        assert_eq!(mesh.edge_start.len(), 13);
        assert_eq!(mesh.positions.len(), mesh.normals.len());
        // Every normal is a unit vector.
        for n in mesh.normals.chunks(3) {
            let length = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            assert!((length - 1.0).abs() < 1e-4, "{n:?}");
        }
        // Winding agrees with the normals: each triangle faces the way its
        // vertices' normals point.
        for t in mesh.indices.chunks(3) {
            let p = |i: u32| {
                let i = i as usize * 3;
                [
                    mesh.positions[i],
                    mesh.positions[i + 1],
                    mesh.positions[i + 2],
                ]
            };
            let (a, b, c) = (p(t[0]), p(t[1]), p(t[2]));
            let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            let cross = [
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0],
            ];
            let n = t[0] as usize * 3;
            let dot = cross[0] * mesh.normals[n]
                + cross[1] * mesh.normals[n + 1]
                + cross[2] * mesh.normals[n + 2];
            assert!(dot > 0.0);
        }
    }

    #[test]
    fn an_occt_exception_comes_back_as_an_error_with_its_message() {
        let error = ffi::make_box(0.0, 1.0, 1.0)
            .err()
            .expect("a zero-size box must fail");
        assert!(!error.what().is_empty());
        assert!(ffi::read_brep(b"not a brep").is_err());
    }
}
