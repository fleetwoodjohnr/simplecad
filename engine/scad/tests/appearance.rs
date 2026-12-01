//! Part colours and opacity (brief §16): saved with the project, kept through rebuilds, undone and redone, and carried
//! with a part when it is copied.

use scad::document::Model;
use serde_json::json;
use std::collections::HashMap;

fn with_box() -> (Model, String, scad::rebuild::Shape) {
    let mut model = Model::empty();
    let (name, shape) = scad::rebuild::create_primitive(
        &mut model,
        "box",
        json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
    )
    .unwrap();
    (model, name, std::rc::Rc::new(shape))
}

fn look(model: &Model, name: &str) -> (Option<String>, Option<f64>) {
    let found = model
        .appearances()
        .into_iter()
        .find(|each| each.name == name)
        .unwrap();
    (found.color, found.opacity)
}

#[test]
fn a_part_takes_a_colour_and_opacity_and_goes_back_to_the_default() {
    let (mut model, name, _) = with_box();
    assert_eq!(look(&model, &name), (None, None));
    model
        .set_appearance(
            std::slice::from_ref(&name),
            Some(Some("#E8A33A".into())),
            Some(Some(0.5)),
        )
        .unwrap();
    // Written the one way, whatever the case or the short form it came in.
    assert_eq!(look(&model, &name), (Some("#e8a33a".into()), Some(0.5)));
    model
        .set_appearance(std::slice::from_ref(&name), Some(Some("#0af".into())), None)
        .unwrap();
    assert_eq!(look(&model, &name), (Some("#00aaff".into()), Some(0.5)));
    // Fully opaque is the default: nothing is kept for it.
    model
        .set_appearance(std::slice::from_ref(&name), None, Some(Some(1.0)))
        .unwrap();
    assert_eq!(look(&model, &name).1, None);
    model
        .set_appearance(std::slice::from_ref(&name), Some(None), Some(None))
        .unwrap();
    assert_eq!(look(&model, &name), (None, None));
    // What can't be a colour or an opacity is refused, and says so.
    for bad in ["red", "#12", "#gggggg", "e8a33a"] {
        assert!(
            model
                .set_appearance(std::slice::from_ref(&name), Some(Some(bad.into())), None)
                .is_err(),
            "{bad}"
        );
    }
    assert!(
        model
            .set_appearance(std::slice::from_ref(&name), None, Some(Some(0.0)))
            .is_err()
    );
    assert!(
        model
            .set_appearance(&["Nothing".into()], Some(Some("#ffffff".into())), None)
            .is_err()
    );
}

#[test]
fn the_look_is_saved_kept_through_an_edit_of_an_earlier_step_and_undone() {
    let (mut model, name, shape) = with_box();
    let id = model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    model
        .set_appearance(
            std::slice::from_ref(&name),
            Some(Some("#336699".into())),
            Some(Some(0.4)),
        )
        .unwrap();

    // Saved and opened again.
    let bytes = model.save(&[]).unwrap();
    let reopened = Model::open(&scad::project::read(&bytes).unwrap());
    assert_eq!(look(&reopened, &name), (Some("#336699".into()), Some(0.4)));

    // A change to the part's own step rebuilds it: the look stays.
    let step = model.steps().into_iter().next().unwrap();
    let shown = HashMap::from([(id, shape)]);
    let report = model
        .edit_step_settings(
            &step.id,
            [("width".to_string(), "50 mm".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    assert_eq!(look(&model, &name), (Some("#336699".into()), Some(0.4)));

    // Undo takes back the edit first, with the look still on; the next takes the look off. Redo puts them back in turn.
    model.undo().unwrap();
    assert_eq!(look(&model, &name), (Some("#336699".into()), Some(0.4)));
    model.undo().unwrap();
    assert_eq!(look(&model, &name), (None, None));
    model.redo().unwrap();
    assert_eq!(look(&model, &name), (Some("#336699".into()), Some(0.4)));
    model.redo().unwrap();
    assert_eq!(look(&model, &name), (Some("#336699".into()), Some(0.4)));
}
