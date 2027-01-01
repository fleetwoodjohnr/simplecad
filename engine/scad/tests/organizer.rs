//! A drawer's organizer: every item a part of its own, the right size and clear of the others, which stays the same part
//! while the layout round it changes.

use scad::document::Model;
use scad::rebuild::{Report, Shape};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::f64::consts::PI;
use std::rc::Rc;

type Shown = HashMap<String, Shape>;

fn drawer(items: Value) -> Value {
    json!({ "system": "exact", "width": 300, "depth": 200, "height": 60, "clearance": 1, "wall": 1.2, "floor": 1.6,
        "corner": 4, "items": items })
}

fn bin(id: &str, x: f64, y: f64, width: f64, depth: f64) -> Value {
    json!({ "id": id, "label": "Bin", "kind": "bin", "x": x, "y": y, "width": width, "depth": depth, "height": 40,
        "columns": 1, "rows": 1 })
}

fn with(mut item: Value, more: Value) -> Value {
    for (key, value) in more.as_object().unwrap() {
        item[key] = value.clone();
    }
    item
}

fn shown_of(report: &Report) -> Shown {
    report
        .bodies
        .iter()
        .filter_map(|body| Some((body.id.clone(), body.shape.clone()?)))
        .collect()
}

fn make(layout: Value) -> Result<(Model, Report), String> {
    let mut model = Model::empty();
    let report = model.add_organizer(layout, &[], &HashMap::new())?;
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    Ok((model, report))
}

fn refused(layout: Value) -> String {
    match make(layout) {
        Ok(_) => panic!("the layout was accepted"),
        Err(message) => message,
    }
}

fn part(report: &Report, name: &str) -> Shape {
    let found = report.bodies.iter().find(|body| body.name == name);
    found
        .unwrap_or_else(|| panic!("no {name}"))
        .shape
        .clone()
        .unwrap()
}

fn names(report: &Report) -> Vec<&str> {
    report
        .bodies
        .iter()
        .map(|body| body.name.as_str())
        .collect()
}

fn step(model: &Model) -> String {
    model.steps()[0].id.clone()
}

fn close(value: f64, expected: f64, what: &str) {
    assert!(
        (value - expected).abs() < 1e-3 * expected.abs().max(1.0),
        "{what}: {value} is not {expected}"
    );
}

fn bounds(shape: &occt::Shape, expected: [f64; 6]) {
    let found = occt::bounds(shape).unwrap();
    for (axis, (got, want)) in found.iter().zip(expected).enumerate() {
        assert!(
            (got - want).abs() < 1e-3,
            "bound {axis}: {got} vs {want} in {found:?}"
        );
    }
}

/// A part that prints: valid, closed and in one piece.
fn sound(shape: &occt::Shape, what: &str) {
    assert!(occt::is_valid(shape).unwrap(), "{what} is not valid");
    assert_eq!(occt::open_edges(shape), 0, "{what} is open");
    assert_eq!(occt::solid_count(shape), 1, "{what} is in pieces");
}

/// A rounded rectangle's area.
fn rounded(width: f64, depth: f64, radius: f64) -> f64 {
    width * depth - (4.0 - PI) * radius * radius
}

#[test]
fn a_bin_is_the_size_typed_where_it_was_put() {
    let (model, report) = make(drawer(json!([bin("a", 10.0, 20.0, 80.0, 60.0)]))).unwrap();
    assert_eq!(names(&report), ["Bin"]);
    assert_eq!(model.history_len("undo"), 1);
    let shape = part(&report, "Bin");
    sound(&shape, "the bin");
    // The drawer's clearance is round the outside, so the plan's corner is 1 mm in.
    bounds(&shape, [11.0, 21.0, 0.0, 91.0, 81.0, 40.0]);
    close(
        occt::volume(&shape),
        rounded(80.0, 60.0, 4.0) * 40.0 - rounded(77.6, 57.6, 2.8) * 38.4,
        "volume",
    );
    // Its sides are true planes: the underside, the rim, the floor and four walls inside and out, and nothing split.
    let faces = occt::faces(&shape).unwrap();
    assert_eq!(faces.len(), 19);
    assert_eq!(faces.iter().filter(|face| face.planar).count(), 11);
}

#[test]
fn compartments_are_walled_off_and_a_scoop_notch_and_ledge_leave_one_sound_part() {
    let divided = with(
        bin("a", 0.0, 0.0, 120.0, 80.0),
        json!({ "columns": 3, "rows": 2 }),
    );
    let (_, report) = make(drawer(json!([divided]))).unwrap();
    let cell = [(120.0 - 1.2 * 4.0) / 3.0, (80.0 - 1.2 * 3.0) / 2.0];
    close(
        occt::volume(&part(&report, "Bin")),
        rounded(120.0, 80.0, 4.0) * 40.0 - 6.0 * rounded(cell[0], cell[1], 2.8) * 38.4,
        "six compartments",
    );
    sound(&part(&report, "Bin"), "six compartments");

    let plain = occt::volume(&part(&report, "Bin"));
    for (extra, more) in [("scoop", true), ("ledge", true), ("notch", false)] {
        let item = with(
            bin("a", 0.0, 0.0, 120.0, 80.0),
            json!({ "columns": 3, "rows": 2, extra: true }),
        );
        let (_, report) = make(drawer(json!([item]))).unwrap();
        let shape = part(&report, "Bin");
        sound(&shape, extra);
        bounds(&shape, [1.0, 1.0, 0.0, 121.0, 81.0, 40.0]);
        assert_eq!(occt::volume(&shape) > plain, more, "{extra}");
    }
    // Labels are engraved in the ledges, the first at the back left.
    let item = |text: &str| {
        let more = json!({ "columns": 3, "rows": 2, "ledge": true, "text": text });
        drawer(json!([with(bin("a", 0.0, 0.0, 120.0, 80.0), more)]))
    };
    let blank = occt::volume(&part(&make(item("")).unwrap().1, "Bin"));
    let marked = part(&make(item("M3 | | M5 | M6")).unwrap().1, "Bin");
    sound(&marked, "labelled");
    assert!(occt::volume(&marked) < blank - 1.0);
    let corner = |x: f64, y: f64| {
        let ledge = occt::make_box(30.0, 10.0, 0.7).unwrap();
        let at = occt::trsf_translation(&[x, y, 39.2]);
        let ledge = occt::transform_shape(&ledge, &at, true).unwrap();
        occt::volume(&ledge) - occt::common_volume(&ledge, &marked).unwrap()
    };
    assert!(corner(6.0, 69.0) > 1.0, "the back left one is labelled");
    assert!(
        corner(45.0, 69.0) < 1e-3,
        "the one beside it was left blank"
    );
    assert!(
        refused(item(
            "far too much to say about these things, whatever they are"
        ))
        .contains("too long")
    );

    // All of them, on sizes from a coin tray to a whole drawer.
    for (width, depth, height, columns, rows) in [
        (30.0, 30.0, 15.0, 1, 1),
        (60.0, 40.0, 25.0, 2, 1),
        (250.0, 190.0, 58.0, 5, 3),
        (40.0, 190.0, 30.0, 1, 1),
    ] {
        let item = with(
            bin("a", 0.0, 0.0, width, depth),
            json!({ "height": height, "columns": columns, "rows": rows, "scoop": true, "notch": true, "ledge": true }),
        );
        let (_, report) = make(drawer(json!([item]))).unwrap();
        sound(&part(&report, "Bin"), &format!("{width} × {depth}"));
    }
}

#[test]
fn a_holder_has_a_pocket_for_each_thing_with_its_clearance() {
    let holder = |more: Value| {
        with(
            json!({ "id": "a", "label": "AA batteries", "kind": "holder", "x": 0, "y": 0, "width": 70, "depth": 40,
                "height": 22, "columns": 4, "rows": 2, "pocket": "round", "across": 14.5, "pocket_depth": 20, "clearance": 0.5 }),
            more,
        )
    };
    let block = rounded(70.0, 40.0, 4.0) * 22.0;
    let (_, report) = make(drawer(json!([holder(json!({}))]))).unwrap();
    let standing = part(&report, "AA batteries");
    sound(&standing, "standing");
    close(
        occt::volume(&standing),
        block - 8.0 * PI * 7.5 * 7.5 * 20.0,
        "eight standing",
    );

    // Lying, a battery is half sunk: half its round is above the block.
    let lying = json!({ "pocket": "lying", "along": 50.5, "columns": 4, "rows": 1, "depth": 60, "height": 12 });
    let (_, report) = make(drawer(json!([holder(lying)]))).unwrap();
    let lying = part(&report, "AA batteries");
    sound(&lying, "lying");
    close(
        occt::volume(&lying),
        rounded(70.0, 60.0, 4.0) * 12.0 - 4.0 * PI * 7.5 * 7.5 / 2.0 * 51.0,
        "four lying",
    );

    // And turned, the same one on its side.
    let turned = json!({ "pocket": "lying_across", "across": 50.5, "along": 14.5, "columns": 1, "rows": 4,
        "width": 60, "depth": 70, "height": 12 });
    let (_, report) = make(drawer(json!([holder(turned)]))).unwrap();
    let turned = part(&report, "AA batteries");
    sound(&turned, "turned");
    close(
        occt::volume(&turned),
        occt::volume(&lying),
        "four lying, turned",
    );

    let cards = json!({ "pocket": "rect", "across": 24, "along": 2.1, "columns": 2, "rows": 8 });
    let (_, report) = make(drawer(json!([holder(cards)]))).unwrap();
    let cards = part(&report, "AA batteries");
    sound(&cards, "cards");
    close(
        occt::volume(&cards),
        block - 16.0 * 24.5 * 2.6 * 20.0,
        "sixteen cards",
    );

    assert!(refused(drawer(json!([holder(json!({ "columns": 5 }))]))).contains("5 × 2 pockets"));
    assert!(refused(drawer(json!([holder(json!({ "height": 15 }))]))).contains("at least"));
}

#[test]
fn a_layout_that_cannot_be_made_is_refused_with_the_reason() {
    let a = || bin("a", 0.0, 0.0, 80.0, 60.0);
    assert!(refused(drawer(json!([]))).contains("Add something"));
    assert!(refused(drawer(json!([a(), bin("b", 79.0, 0.0, 50.0, 50.0)]))).contains("overlap"));
    assert!(refused(drawer(json!([a(), bin("a", 100.0, 0.0, 50.0, 50.0)]))).contains("the same"));
    // 300 less 1 mm of clearance each side.
    assert!(refused(drawer(json!([bin("a", 218.5, 0.0, 80.0, 60.0)]))).contains("sticks out"));
    assert!(make(drawer(json!([bin("a", 218.0, 138.0, 80.0, 60.0)]))).is_ok());
    assert!(refused(drawer(json!([with(a(), json!({ "height": 61 }))]))).contains("61.0 mm"));
    assert!(refused(drawer(json!([with(a(), json!({ "columns": 30 }))]))).contains("under 4 mm"));
    assert!(
        refused(drawer(json!([with(a(), json!({ "columns": 1.5 }))]))).contains("whole number")
    );
    assert!(refused(drawer(json!([with(a(), json!({ "width": "80" }))]))).contains("width"));
    assert!(
        refused(drawer(json!([with(a(), json!({ "kind": "vase" }))]))).contains("kind of part")
    );
    let many: Vec<Value> = (0..201)
        .map(|i| bin(&i.to_string(), 0.0, 0.0, 10.0, 10.0))
        .collect();
    assert!(refused(drawer(json!(many))).contains("200"));
}

#[test]
fn a_bin_stays_the_same_part_while_the_layout_round_it_changes() {
    let (mut model, report) = make(drawer(json!([
        bin("a", 0.0, 0.0, 80.0, 60.0),
        bin("b", 81.0, 0.0, 80.0, 60.0),
    ])))
    .unwrap();
    assert_eq!(names(&report), ["Bin", "Bin2"]);
    let organizer = step(&model);
    let ids: Vec<String> = report.bodies.iter().map(|body| body.id.clone()).collect();

    // Renamed, and drilled through its floor: both are kept through the edits that follow.
    let report = model
        .rename_body("Bin", "Pens", &[], &shown_of(&report))
        .unwrap();
    let mut shown = shown_of(&report);
    let whole = shown[&ids[0]].clone();
    let under = (0..)
        .zip(occt::faces(&whole).unwrap())
        .find(|(_, face)| face.normal[2] < -0.99)
        .unwrap()
        .0;
    let picked = scad::align::PickedFace {
        name: "Pens",
        shape: &whole,
        index: under,
    };
    let inputs = json!({ "style": "simple", "depth_mode": "through", "diameter": "6 mm" });
    let drilled =
        scad::rebuild::create_face_feature(&mut model, picked, "hole", inputs, None).unwrap();
    let hole = PI * 9.0 * 1.6;
    close(
        occt::volume(&drilled),
        occt::volume(&whole) - hole,
        "drilled",
    );
    shown.insert(ids[0].clone(), Rc::new(drilled));

    // The plan's view of it, with the names as they are now.
    let layout = |model: &Model| -> Value {
        let steps = model.steps();
        let settings = steps[0].face_settings.clone().unwrap();
        serde_json::from_str(&settings["layout"]).unwrap()
    };
    let mut plan = layout(&model);
    assert_eq!(plan["items"][0]["name"], "Pens");
    assert_eq!(plan["items"][1]["name"], "Bin2");

    // The first moved, the second gone, and two new ones, one of them called what the first was made as.
    plan["items"][0]["y"] = json!(70);
    plan["items"][1] = bin("c", 0.0, 0.0, 80.0, 60.0);
    plan["items"]
        .as_array_mut()
        .unwrap()
        .push(bin("d", 100.0, 0.0, 50.0, 50.0));
    let report = model.edit_organizer(&organizer, plan, &[], &shown).unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    assert_eq!(report.bodies.len(), 3);
    let pens = report
        .bodies
        .iter()
        .find(|body| body.name == "Pens")
        .unwrap();
    assert_eq!(pens.id, ids[0]);
    assert!(!report.bodies.iter().any(|body| body.id == ids[1]));
    bounds(
        pens.shape.as_ref().unwrap(),
        [1.0, 71.0, 0.0, 81.0, 131.0, 40.0],
    );
    close(
        occt::volume(pens.shape.as_ref().unwrap()),
        occt::volume(&whole) - hole,
        "still drilled",
    );

    // One deleted in the view is not in the plan any more, and doesn't come back with the next edit.
    let gone = report
        .bodies
        .iter()
        .find(|body| body.name != "Pens")
        .unwrap();
    let report = model
        .delete_bodies(
            std::slice::from_ref(&gone.name),
            None,
            &[],
            &shown_of(&report),
        )
        .unwrap();
    assert_eq!(report.bodies.len(), 2);
    let plan = layout(&model);
    assert_eq!(plan["items"].as_array().unwrap().len(), 2);
    let report = model
        .edit_organizer(&organizer, plan, &[], &shown_of(&report))
        .unwrap();
    assert_eq!(report.bodies.len(), 2);

    // Saved, opened again, and taken back: the delete and the edit before it.
    let file = model.save(&[]).unwrap();
    let mut again = Model::open(&scad::project::read(&file).unwrap());
    assert_eq!(layout(&again), layout(&model));
    for _ in 0..3 {
        again.undo().unwrap();
    }
    let before = layout(&again);
    let names: Vec<&Value> = before["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| &item["name"])
        .collect();
    assert_eq!(names, ["Pens", "Bin2"]);
}

fn gridfinity(items: Value, more: Value) -> Value {
    with(
        json!({ "system": "gridfinity", "width": 300, "depth": 400, "height": 70, "clearance": 1, "wall": 1.2,
            "items": items }),
        more,
    )
}

/// `wide` × `deep` cells, `units` of 7 mm high, its first cell at (`x`, `y`).
fn cells(id: &str, [x, y, wide, deep, units]: [u32; 5]) -> Value {
    with(
        bin(
            id,
            f64::from(x) * 42.0,
            f64::from(y) * 42.0,
            f64::from(wide) * 42.0,
            f64::from(deep) * 42.0,
        ),
        json!({ "height": units * 7 }),
    )
}

#[test]
fn a_gridfinity_bin_stands_in_its_baseplate_and_others_stand_on_it() {
    let items = json!([cells("a", [0, 0, 2, 1, 3]), cells("b", [2, 0, 1, 1, 3])]);
    let options = json!({ "lip": true, "baseplate": true, "fill": true });
    let (_, report) = make(gridfinity(items, options)).unwrap();
    assert_eq!(
        names(&report),
        [
            "Bin",
            "Bin2",
            "Baseplate",
            "Baseplate2",
            "Baseplate3",
            "Baseplate4"
        ]
    );
    // Seven cells in 300 mm leave 3 mm each side; nine in 400 leave 11. Flush with the plate's underside.
    let first = part(&report, "Bin");
    sound(&first, "a 2 × 1 bin");
    bounds(&first, [3.25, 11.25, 0.0, 86.75, 52.75, 24.8]);
    let second = part(&report, "Bin2");
    sound(&second, "a 1 × 1 bin");
    let plates: Vec<Shape> = ["Baseplate", "Baseplate2", "Baseplate3", "Baseplate4"]
        .map(|name| part(&report, name))
        .to_vec();
    let mut area = 0.0;
    for plate in &plates {
        sound(plate, "a baseplate piece");
        let [x0, y0, z0, x1, y1, z1] = occt::bounds(plate).unwrap()[..] else {
            panic!()
        };
        assert!(x1 - x0 <= 256.0 && y1 - y0 <= 256.0, "{x0} {y0} {x1} {y1}");
        assert!(z0.abs() < 1e-3 && (z1 - 4.65).abs() < 1e-3);
        area += (x1 - x0) * (y1 - y0);
        for bin in [&first, &second] {
            let shared = occt::common_volume(plate, bin).unwrap();
            assert!(shared < 1e-6, "{shared} mm³ in the plate");
        }
    }
    close(
        area,
        298.0 * 398.0,
        "the pieces make up the drawer less its clearance",
    );

    // It stands on the slopes, so it can't sink. Lifted off them, it has 0.25 mm of play each way.
    let into = |by: [f64; 3]| {
        let moved = occt::transform_shape(&first, &occt::trsf_translation(&by), true).unwrap();
        occt::common_volume(&plates[0], &moved).unwrap()
    };
    assert!(into([0.0, 0.0, -0.1]) > 1e-3);
    assert!(into([0.2, 0.0, 0.35]) < 1e-6);
    assert!(into([0.3, 0.0, 0.35]) > 1e-3);
    // One stacked on another stands in its lip the same way.
    let stacked = |by: [f64; 3]| {
        let other = occt::transform_shape(&second, &occt::trsf_translation(&by), true).unwrap();
        occt::common_volume(&first, &other).unwrap()
    };
    assert!(stacked([-84.0, 0.0, 21.0]) < 1e-6);
    assert!(stacked([-84.4, 0.0, 21.0]) > 1e-3);
}

#[test]
fn gridfinity_bins_take_every_option_and_holders_their_feet() {
    for (wall, lip, magnets) in [(1.2, true, true), (1.2, false, false), (3.0, true, false)] {
        let options =
            json!({ "scoop": true, "notch": true, "ledge": true, "columns": 2, "rows": 1 });
        let things = json!({ "label": "AA batteries", "kind": "holder", "pocket": "round", "across": 14.5,
            "pocket_depth": 20, "clearance": 0.6, "columns": 2, "rows": 2 });
        let items = json!([
            with(cells("a", [0, 0, 3, 2, 5]), options),
            with(cells("b", [3, 0, 1, 1, 4]), things),
            cells("c", [3, 1, 1, 1, 2]),
        ]);
        let (_, report) = make(gridfinity(
            items,
            json!({ "wall": wall, "lip": lip, "magnets": magnets, "baseplate": true }),
        ))
        .unwrap();
        for body in &report.bodies {
            sound(
                body.shape.as_ref().unwrap(),
                &format!("{} ({wall}, {lip}, {magnets})", body.name),
            );
        }
        // Over the plate's own magnets, and with a lip on the bins only.
        let lift = if magnets { 3.2 } else { 0.0 };
        let top = |name: &str| occt::bounds(&part(&report, name)).unwrap()[5];
        close(
            top("Bin"),
            lift + 35.0 + if lip { 3.8 } else { 0.0 },
            "the bin's top",
        );
        close(top("AA batteries"), lift + 28.0, "the holder's top");
    }
}

#[test]
fn gridfinity_layouts_are_checked_and_the_baseplate_follows_the_switch() {
    let plain = json!({});
    let one = |place| json!([cells("a", place)]);
    assert!(
        refused(gridfinity(
            json!([bin("a", 0.0, 0.0, 80.0, 42.0)]),
            plain.clone()
        ))
        .contains("42 mm grid")
    );
    assert!(refused(gridfinity(one([0, 0, 1, 1, 1]), plain.clone())).contains("7 mm"));
    assert!(refused(gridfinity(one([6, 0, 2, 1, 3]), plain.clone())).contains("sticks out"));
    assert!(refused(gridfinity(one([0, 0, 1, 1, 10]), json!({ "lip": true }))).contains("73.8 mm"));
    assert!(make(gridfinity(one([0, 0, 1, 1, 10]), plain.clone())).is_ok());
    assert!(
        refused(gridfinity(one([0, 0, 1, 1, 3]), json!({ "width": 40 }))).contains("too small")
    );

    let (mut model, report) = make(gridfinity(
        one([0, 0, 1, 1, 3]),
        json!({ "baseplate": true, "bed_width": 400, "bed_depth": 400 }),
    ))
    .unwrap();
    assert_eq!(names(&report), ["Bin", "Baseplate"]);
    let report = model
        .delete_bodies(&["Baseplate".into()], None, &[], &shown_of(&report))
        .unwrap();
    assert_eq!(names(&report), ["Bin"]);
    let settings = model.steps()[0].face_settings.clone().unwrap();
    let layout: Value = serde_json::from_str(&settings["layout"]).unwrap();
    assert_eq!(layout["baseplate"], false);
    let organizer = step(&model);
    let report = model
        .edit_organizer(&organizer, layout, &[], &shown_of(&report))
        .unwrap();
    assert_eq!(names(&report), ["Bin"]);
}
