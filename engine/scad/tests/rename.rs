//! Renaming a part (brief §19, as 0.2.0's `rename_body`): every step that names it follows, nothing is rebuilt, and it
//! can be undone.

use scad::document::Model;
use serde_json::json;
use std::collections::HashMap;
use std::rc::Rc;

fn shown(
    model: &Model,
    shapes: &[(&str, scad::rebuild::Shape)],
) -> HashMap<String, scad::rebuild::Shape> {
    shapes
        .iter()
        .map(|(name, shape)| {
            let id = model.payload["bodies"]
                .as_array()
                .unwrap()
                .iter()
                .find(|b| b["name"] == *name)
                .unwrap()["id"]
                .as_str()
                .unwrap()
                .to_owned();
            (id, shape.clone())
        })
        .collect()
}

/// A box with its top edge rounded and a hole in it, and a second box beside it.
fn model() -> (Model, HashMap<String, scad::rebuild::Shape>) {
    let mut model = Model::empty();
    let (name, shape) = scad::rebuild::create_primitive(
        &mut model,
        "box",
        json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
    )
    .unwrap();
    let shape = Rc::new(shape);
    let mut on_screen = shown(&model, &[(&name, shape.clone())]);
    let edges = occt::edge_fingerprints(&shape).unwrap();
    let corner = (0..edges.len())
        .min_by(|a, b| {
            let far = |i: &usize| edges[*i].curve.center.iter().map(|c| c * c).sum::<f64>();
            far(a).total_cmp(&far(b))
        })
        .unwrap() as u32;
    let report = model
        .add_edge_finish("fillet", &name, &[corner], "2 mm", &[], &on_screen)
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    on_screen = report
        .bodies
        .iter()
        .filter_map(|b| Some((b.id.clone(), b.shape.clone()?)))
        .collect();
    let (second, other) = scad::rebuild::create_primitive(
        &mut model,
        "box",
        json!({ "width": "10 mm", "depth": "10 mm", "height": "10 mm" }),
    )
    .unwrap();
    let id = model.payload["bodies"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["name"] == second.as_str())
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    on_screen.insert(id, Rc::new(other));
    (model, on_screen)
}

fn volumes(model: &Model, on_screen: &HashMap<String, scad::rebuild::Shape>) -> Vec<(String, i64)> {
    let mut found: Vec<(String, i64)> = model.payload["bodies"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| {
            (
                b["name"].as_str().unwrap().to_owned(),
                (occt::volume(&on_screen[b["id"].as_str().unwrap()]) * 1000.0).round() as i64,
            )
        })
        .collect();
    found.sort();
    found
}

#[test]
fn a_renamed_part_keeps_its_steps_and_its_shape_and_rebuilds_nothing() {
    let (mut model, on_screen) = model();
    let before = volumes(&model, &on_screen);
    assert_eq!(
        before
            .iter()
            .map(|(name, _)| name.as_str())
            .collect::<Vec<_>>(),
        ["Box", "Box2"]
    );
    let report = model.rename_body("Box", "Wall", &[], &on_screen).unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    assert!(
        report.rebuilt.is_empty(),
        "a rename rebuilt {:?}",
        report.rebuilt
    );
    let now: HashMap<String, scad::rebuild::Shape> = report
        .bodies
        .iter()
        .filter_map(|b| Some((b.id.clone(), b.shape.clone()?)))
        .collect();
    let after = volumes(&model, &now);
    assert_eq!(
        after
            .iter()
            .map(|(name, _)| name.as_str())
            .collect::<Vec<_>>(),
        ["Box2", "Wall"]
    );
    assert_eq!(
        after.iter().find(|(name, _)| name == "Wall").unwrap().1,
        before.iter().find(|(name, _)| name == "Box").unwrap().1
    );
    // The steps that made it carry the new name, so the History reads as the part does.
    let names: Vec<String> = model.steps().into_iter().map(|step| step.name).collect();
    assert!(
        names.contains(&"Wall".to_string()) && !names.contains(&"Box".to_string()),
        "{names:?}"
    );

    // Saved and opened again, it rebuilds from scratch under the new name.
    let bytes = model.save(&[]).unwrap();
    let mut reopened = Model::open(&scad::project::read(&bytes).unwrap());
    let report = reopened
        .rename_body("Wall", "Box", &bytes, &HashMap::new())
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
}

#[test]
fn a_rename_is_one_undo_and_a_name_that_will_not_do_is_refused_and_says_why() {
    let (mut model, on_screen) = model();
    model.rename_body("Box", "Wall", &[], &on_screen).unwrap();
    model.undo().unwrap();
    assert!(
        model.payload["bodies"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["name"] == "Box")
    );
    model.redo().unwrap();
    assert!(
        model.payload["bodies"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["name"] == "Wall")
    );

    for (old, new, said) in [
        ("Box2", "Wall", "already"),
        ("Box2", "  ", "name"),
        ("Box2", "A\nB", "name"),
        ("Box2", &"x".repeat(80), "long"),
        ("Nothing", "Other", "no part"),
    ] {
        let Err(error) = model.rename_body(old, new, &[], &on_screen) else {
            panic!("{old} to {new:?} was allowed")
        };
        assert!(
            error.to_lowercase().contains(said),
            "{old} to {new:?}: {error}"
        );
    }
    // The same name, or one with spaces round it, is no change at all.
    assert!(
        model
            .rename_body("Wall", " Wall ", &[], &on_screen)
            .is_err()
            || model.payload["bodies"][0]["name"] == "Wall"
    );
}

#[test]
fn a_group_is_renamed_too_and_a_part_keeps_its_place_in_it() {
    let (mut model, on_screen) = model();
    let group = model
        .group(&["Box".to_string(), "Box2".to_string()])
        .unwrap();
    model.rename_body(&group, "Frame", &[], &on_screen).unwrap();
    let groups = model.groups();
    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].0, "Frame");
    // A part in it renamed: the group lists it by its new name.
    model.rename_body("Box", "Wall", &[], &on_screen).unwrap();
    assert_eq!(model.groups()[0].1, ["Wall", "Box2"]);
    // A group can't take a part's name.
    let Err(error) = model.rename_body("Frame", "Box2", &[], &on_screen) else {
        panic!("allowed")
    };
    assert!(error.contains("already"), "{error}");
}
