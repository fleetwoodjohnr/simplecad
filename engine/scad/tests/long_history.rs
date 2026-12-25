//! The shortcuts that keep a long history fast must give exactly what the full work gives: reused step fingerprints,
//! and undo patches built without copying the model.

use scad::document::{Model, make_patch};
use scad::signatures::{forget, signatures};
use serde_json::{Value, json};

/// The fingerprints as given, and as worked out with nothing remembered.
fn assert_fingerprints(model: &Model, at: &str) {
    let given = signatures(&model.payload).expect("fingerprints");
    forget();
    assert_eq!(Some(given), signatures(&model.payload), "{at}");
}

#[test]
fn a_long_mixed_history_keeps_exact_fingerprints_and_patches() {
    let shape = occt::make_box(40.0, 30.0, 20.0).unwrap();
    let mut model = Model::new_box(occt::write_brep(&shape).unwrap()).unwrap();
    let mut shown = shape;
    let (mut undone, mut made) = (0, 0);
    // The document at each point of the history, and which one is shown.
    let mut points = vec![model.document()];
    let mut at = 0;
    for i in 0..240 {
        let earlier = model.clone();
        // Runs of new steps, broken by undos and redos; a new step after an undo drops the redo list.
        match i % 12 {
            7 | 8 if model.can_undo() => {
                model.move_history(false).unwrap();
                undone += 1;
                at -= 1;
            }
            9 if model.can_redo() => {
                model.move_history(true).unwrap();
                undone -= 1;
                at += 1;
            }
            _ => {
                let before = model.document();
                let (label, inputs) = if i % 5 == 0 {
                    (
                        "Rotate",
                        json!({ "axis": [0, 0, 1], "angle": "15", "pivot": [0.0, 0.0, 0.0] }),
                    )
                } else {
                    (
                        "Move",
                        json!({ "dx": format!("{}", i % 7), "dy": "0", "dz": "1" }),
                    )
                };
                shown = scad::rebuild::create_transform(&mut model, "Box", &shown, label, inputs)
                    .unwrap();
                let history = model.history();
                let patch: &Value = &history["undo"].as_array().unwrap().last().unwrap()["patch"];
                assert_eq!(
                    *patch,
                    make_patch(&model.document(), &before),
                    "patch of step {i}"
                );
                // A new step keeps the order of the list, so its patch has no need to name every step again.
                assert_eq!(
                    patch["collections"]["features"]["order"],
                    Value::Null,
                    "step {i}"
                );
                made += 1;
                points.truncate(at + 1);
                points.push(model.document());
                at += 1;
            }
        }
        assert_eq!(
            model.document(),
            points[at],
            "the document after operation {i}"
        );
        assert_fingerprints(&model, &format!("after operation {i}"));
        // Only what changed is described again (debug builds compare the whole list with one made from scratch).
        for (now, then) in [(&model, &earlier), (&earlier, &model)] {
            let new = now.steps_after(then).iter().filter(|s| s.is_err()).count();
            assert!(new <= 1, "{new} steps described after operation {i}");
        }
    }
    assert!(
        made > 150 && undone > 10,
        "{made} made, {undone} left undone"
    );
    // Every step comes back off: each patch still reverses the one it was made from.
    while at > 0 {
        model.move_history(false).unwrap();
        at -= 1;
        assert_eq!(model.document(), points[at], "undoing everything, at {at}");
        assert_fingerprints(&model, "undoing everything");
    }
}

#[test]
fn a_changed_step_parameter_or_input_step_is_never_given_its_old_fingerprint() {
    let mut model = json!({
        "parameters": [{ "name": "w", "expression": "10" }, { "name": "d", "expression": "w * 2" }],
        "features": [
            { "id": "a", "type": "box", "inputs": { "width": "d" }, "outputs": ["A"], "output_ids": { "A": "o" } },
            { "id": "b", "type": "move", "inputs": { "dx": "1" }, "outputs": ["A"], "output_ids": { "A": "o" },
              "bindings": { "A": { "feature_id": "a", "object_id": "o" } } },
        ],
    });
    let mut seen = vec![signatures(&model).unwrap()];
    // Each change keeps both step IDs. The first reaches `a` only through `d`'s expression.
    for (pointer, value) in [
        ("/parameters/0/expression", json!("11")),
        ("/features/0/inputs/width", json!("d + 1")),
        ("/features/1/inputs/dx", json!("2")),
    ] {
        *model.pointer_mut(pointer).unwrap() = value;
        let given = signatures(&model).unwrap();
        forget();
        assert_eq!(Some(&given), signatures(&model).as_ref(), "{pointer}");
        let last = seen.last().unwrap();
        assert_ne!(last["b"], given["b"], "{pointer} reaches the later step");
        seen.push(given);
    }
}
