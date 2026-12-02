//! Face textures (brief §8): one Texture step can cover several faces, and editing or removing it does so for all of
//! them. A step saved with one face rebuilds as it always did.

use scad::align::PickedFace;
use scad::document::Model;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::rc::Rc;

struct Block {
    model: Model,
    name: String,
    shape: scad::rebuild::Shape,
}

impl Block {
    fn new() -> Self {
        let mut model = Model::empty();
        let (name, shape) = scad::rebuild::create_primitive(
            &mut model,
            "box",
            json!({ "width": "40 mm", "depth": "30 mm", "height": "20 mm" }),
        )
        .unwrap();
        Block {
            model,
            name,
            shape: Rc::new(shape),
        }
    }

    /// The face furthest along `axis` (0 x, 1 y, 2 z), or furthest back along it when `low`.
    fn face(&self, axis: usize, low: bool) -> u32 {
        (0..occt::faces(&self.shape).unwrap().len() as u32)
            .max_by(|a, b| {
                let at = |i: &u32| occt::face_fingerprint(&self.shape, *i).unwrap().center[axis];
                if low {
                    at(b).total_cmp(&at(a))
                } else {
                    at(a).total_cmp(&at(b))
                }
            })
            .unwrap()
    }

    /// A texture on `index` and perhaps `also`: the part as built, and the model holding the step.
    fn textured(&self, index: u32, also: &[u32]) -> (Block, Value) {
        let mut inputs = json!({ "pattern": "grid", "mode": "raised", "size": "3 mm", "spacing": "2 mm", "depth": "0.6 mm" });
        if !also.is_empty() {
            inputs["also"] = json!(also);
        }
        let mut model = self.model.clone();
        let picked = PickedFace {
            name: &self.name,
            shape: &self.shape,
            index,
        };
        let (shape, _) = scad::rebuild::create_noted_face_feature(
            &mut model,
            picked,
            "face_texture",
            inputs,
            None,
        )
        .unwrap();
        let step = model.payload["features"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()
            .clone();
        (
            Block {
                model,
                name: self.name.clone(),
                shape: Rc::new(shape),
            },
            step,
        )
    }

    fn volume(&self) -> f64 {
        occt::volume(&self.shape)
    }
}

#[test]
fn one_step_textures_several_faces_and_saves_them_with_the_step() {
    let block = Block::new();
    let (top, front) = (block.face(2, false), block.face(1, true));
    let base = block.volume();
    let (alone_top, _) = block.textured(top, &[]);
    let (alone_front, _) = block.textured(front, &[]);
    let (both, step) = block.textured(top, &[front]);
    // Patterns on two faces don't meet: each adds what it adds alone.
    let added = |part: &Block| part.volume() - base;
    assert!(added(&alone_top) > 1.0 && added(&alone_front) > 1.0);
    assert!(
        (added(&both) - added(&alone_top) - added(&alone_front)).abs() < 0.01 * added(&both),
        "{} {} {}",
        added(&both),
        added(&alone_top),
        added(&alone_front)
    );
    assert_eq!(
        step["inputs"]["faces"].as_array().map(Vec::len),
        Some(2),
        "{step}"
    );
    assert!(
        step["inputs"].get("also").is_none(),
        "the request's list of faces isn't saved: {step}"
    );
    // One face, as ever: no list.
    let (_, single) = block.textured(top, &[]);
    assert!(single["inputs"].get("faces").is_none(), "{single}");
}

/// The volume of the part with a texture on `index` (and `also`) after History makes it 0.3 mm deep.
fn thinner(block: &Block, index: u32, also: &[u32]) -> f64 {
    let (mut part, step) = block.textured(index, also);
    let id = part.model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let shown = HashMap::from([(id, part.shape.clone())]);
    let report = part
        .model
        .edit_step_settings(
            step["id"].as_str().unwrap(),
            [("depth".to_string(), "0.3 mm".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    occt::volume(report.bodies[0].shape.as_ref().unwrap())
}

#[test]
fn editing_the_step_changes_every_face_it_covers() {
    let block = Block::new();
    let (top, front) = (block.face(2, false), block.face(1, true));
    let base = block.volume();
    let (both, on_top, on_front) = (
        thinner(&block, top, &[front]) - base,
        thinner(&block, top, &[]) - base,
        thinner(&block, front, &[]) - base,
    );
    assert!(on_top > 1.0 && on_front > 1.0);
    // Each face is 0.3 mm deep now, not 0.6: the two faces together add what each does on its own.
    assert!(
        (both - on_top - on_front).abs() < 0.01 * both,
        "{both} against {on_top} + {on_front}"
    );
    // And less than they did at 0.6 mm.
    let (full, _) = block.textured(top, &[front]);
    assert!(
        both < 0.7 * (full.volume() - base),
        "{both} against {}",
        full.volume() - base
    );
}

/// What finding a face's texture relies on: the size can be written as a scaled expression, and the result differs.
#[test]
fn a_scaled_size_builds_and_changes_the_face() {
    let block = Block::new();
    let top = block.face(2, false);
    let (part, step) = block.textured(top, &[]);
    let id = part.model.payload["bodies"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let shown = HashMap::from([(id, part.shape.clone())]);
    let mut model = part.model.clone();
    let report = model
        .edit_step_settings(
            step["id"].as_str().unwrap(),
            [("size".to_string(), "(3 mm) * 1.1".to_string())].into(),
            &[],
            &shown,
        )
        .unwrap();
    assert!(report.failures.is_empty(), "{:?}", report.failures);
    let scaled = occt::volume(report.bodies[0].shape.as_ref().unwrap());
    assert!(
        (scaled - part.volume()).abs() > 1e-3,
        "{scaled} {}",
        part.volume()
    );
}
