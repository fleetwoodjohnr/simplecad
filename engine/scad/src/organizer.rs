//! A drawer's organizer: bins and holders laid out in one drawer, each a part of its own, from one step.
//!
//! The layout is the step's inputs, as the plan in the window writes it: the drawer's inside size, and the items by where
//! they stand in it, in mm from its front left corner once the clearance is taken off. What an item is for (AA
//! batteries, sticky notes) is the window's catalogue; the step holds only sizes. Two kinds cover them all: a `bin`, open
//! at the top and divided into compartments, and a `holder`, a block with a grid of pockets.
//!
//! A `gridfinity` drawer's items take up whole 42 mm cells and 7 mm of height at a time, still written in mm, and stand on
//! feet in a baseplate.

mod gridfinity;

use crate::accessories::{cuboid, cut};
use crate::rebuild::{Context, Shape, StepError, failed, kernel};
use gridfinity::Grid;
use occt::UniquePtr;
use serde_json::Value;
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::f64::consts::PI;
use std::rc::Rc;

type Solid = UniquePtr<occt::Shape>;

const MOST_ITEMS: usize = 200;
/// Compartments or pockets in one item, and in all of them together: each is a cut to rebuild.
const MOST_CELLS: usize = 400;
const MOST_CELLS_IN_ALL: usize = 2000;
/// How far two parts may run into each other, or out of the drawer, before it counts: sizes are typed to 0.01 mm.
const SLACK: f64 = 0.02;
/// What the baseplate's pieces are known by, with their number; an item's own id is never like it.
pub(crate) const PLATES: &str = "baseplate:";
/// The thinnest a label ledge's flat is, printed without support over a 45° underside.
const LEDGE: f64 = 1.6;

#[derive(Debug, Clone, Copy, PartialEq)]
enum Pocket {
    /// Round things standing up.
    Round,
    /// Round things lying down, half sunk: front to back, or side to side.
    Lying,
    LyingAcross,
    Rect,
}

#[derive(Debug, Clone, PartialEq)]
enum Kind {
    Bin {
        scoop: bool,
        notch: bool,
        ledge: bool,
        /// What is written on the ledges, from the back left, as the drawer is read.
        labels: Vec<String>,
    },
    Holder {
        pocket: Pocket,
        /// The thing's own size across and front to back.
        size: [f64; 2],
        depth: f64,
        clearance: f64,
    },
}

/// What an item's shape depends on, wherever it stands: two alike are built once.
#[derive(Debug, Clone, PartialEq)]
struct Form {
    width: f64,
    depth: f64,
    height: f64,
    columns: usize,
    rows: usize,
    kind: Kind,
}

struct Item {
    id: String,
    label: String,
    /// The low corner, in the drawer.
    at: [f64; 2],
    form: Form,
}

struct Layout {
    wall: f64,
    floor: f64,
    corner: f64,
    /// Gridfinity's, when the drawer is laid out in it.
    grid: Option<Grid>,
    items: Vec<Item>,
}

fn number(from: &Value, key: &str, default: f64, min: f64, max: f64) -> Result<f64, String> {
    let value = match &from[key] {
        Value::Null => default,
        value => value.as_f64().unwrap_or(f64::NAN),
    };
    if (min..=max).contains(&value) {
        return Ok(value);
    }
    Err(format!(
        "Use a {} between {min} and {max} mm.",
        key.replace('_', " ")
    ))
}

fn count(from: &Value, key: &str) -> Result<usize, String> {
    match &from[key] {
        Value::Null => Ok(1),
        value => value
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .filter(|n| (1..=MOST_CELLS).contains(n))
            .ok_or_else(|| format!("Use a whole number of {key}, from 1 to {MOST_CELLS}.")),
    }
}

impl Item {
    fn read(from: &Value, wall: f64, grid: bool) -> Result<Self, String> {
        let text = |key: &str| from[key].as_str().unwrap_or_default().trim().to_owned();
        let (id, label) = (text("id"), text("label"));
        if id.is_empty() || id.len() > 64 || label.is_empty() || label.chars().count() > 64 {
            return Err("An item in this drawer has no name.".into());
        }
        let size = |key, default, min, max| {
            number(from, key, default, min, max).map_err(|error| format!("{label}: {error}"))
        };
        let (columns, rows) = (
            count(from, "columns").map_err(|error| format!("{label}: {error}"))?,
            count(from, "rows").map_err(|error| format!("{label}: {error}"))?,
        );
        if columns * rows > MOST_CELLS {
            return Err(format!("{label}: use at most {MOST_CELLS} compartments."));
        }
        let on = |key: &str| from[key] == true;
        let kind = match from["kind"].as_str() {
            Some("bin") => Kind::Bin {
                scoop: on("scoop"),
                notch: on("notch"),
                ledge: on("ledge"),
                labels: {
                    let written = text("text");
                    if written.chars().count() > 200 {
                        return Err(format!("{label}: use a shorter label."));
                    }
                    let each = written.split('|').map(|one| one.trim().to_owned());
                    if on("ledge") {
                        each.collect()
                    } else {
                        Vec::new()
                    }
                },
            },
            Some("holder") => {
                let pocket = match from["pocket"].as_str() {
                    Some("round") => Pocket::Round,
                    Some("lying") => Pocket::Lying,
                    Some("lying_across") => Pocket::LyingAcross,
                    Some("rect") => Pocket::Rect,
                    _ => return Err(format!("{label}: choose how the pockets are shaped.")),
                };
                let across = size("across", 0.0, 0.5, 1000.0)?;
                let along = match pocket {
                    Pocket::Round => across,
                    _ => size("along", 0.0, 0.5, 1000.0)?,
                };
                Kind::Holder {
                    pocket,
                    size: [across, along],
                    depth: match pocket {
                        Pocket::Lying => across / 2.0,
                        Pocket::LyingAcross => along / 2.0,
                        _ => size("pocket_depth", 10.0, 1.0, 1000.0)?,
                    },
                    clearance: size("clearance", 0.6, 0.0, 10.0)?,
                }
            }
            _ => {
                return Err(format!(
                    "{label}: this version can't make that kind of part."
                ));
            }
        };
        let mut at = [
            size("x", 0.0, -SLACK, 5000.0)?,
            size("y", 0.0, -SLACK, 5000.0)?,
        ];
        let mut sides = [
            size("width", 0.0, 5.0, 2000.0)?,
            size("depth", 0.0, 5.0, 2000.0)?,
        ];
        let height = size("height", 0.0, 3.0, 1000.0)?;
        if grid {
            let whole =
                |value: f64, step: f64| (value / step - (value / step).round()).abs() < 1e-3;
            if !at
                .iter()
                .chain(&sides)
                .all(|value| whole(*value, gridfinity::CELL))
            {
                return Err(format!("{label} isn't on the 42 mm grid."));
            }
            if !whole(height, gridfinity::UNIT) || height < 2.0 * gridfinity::UNIT - SLACK {
                return Err(format!(
                    "{label}: use a height in steps of 7 mm, from 14 mm."
                ));
            }
            at = at.map(|low| low + gridfinity::GAP / 2.0);
            sides = sides.map(|side| side - gridfinity::GAP);
        }
        let item = Self {
            at,
            form: Form {
                width: sides[0],
                depth: sides[1],
                height,
                columns,
                rows,
                kind,
            },
            id,
            label,
        };
        let cell = item.form.cell(wall);
        if let Kind::Holder {
            size, clearance, ..
        } = &item.form.kind
        {
            let needs = size.map(|side| side + clearance);
            if needs[0] > cell[0] + 1e-6 || needs[1] > cell[1] + 1e-6 {
                return Err(format!(
                    "{}: {columns} × {rows} pockets don't fit. Make it larger, or use fewer.",
                    item.label
                ));
            }
        } else if cell[0] < 4.0 || cell[1] < 4.0 {
            return Err(format!(
                "{}: the compartments come out under 4 mm wide. Make it larger, or use fewer.",
                item.label
            ));
        }
        Ok(item)
    }

    /// Whether it has the stacking lip: a holder is flat on top.
    fn lipped(&self, grid: &Grid) -> bool {
        grid.lip && matches!(self.form.kind, Kind::Bin { .. })
    }
}

impl Form {
    /// One compartment's or pocket's room across and front to back, a wall from the next.
    fn cell(&self, wall: f64) -> [f64; 2] {
        let each = |side: f64, count: usize| (side - wall) / count as f64 - wall;
        [each(self.width, self.columns), each(self.depth, self.rows)]
    }

    /// The middles of the compartments or pockets, about the item's own middle; the front row first.
    fn centres(&self, wall: f64) -> Vec<[f64; 2]> {
        let cell = self.cell(wall);
        let along =
            |i: usize, count: usize, pitch: f64| (i as f64 - (count as f64 - 1.0) / 2.0) * pitch;
        (0..self.rows)
            .flat_map(|row| (0..self.columns).map(move |column| (column, row)))
            .map(|(column, row)| {
                [
                    along(column, self.columns, cell[0] + wall),
                    along(row, self.rows, cell[1] + wall),
                ]
            })
            .collect()
    }
}

impl Layout {
    fn read(inputs: &Value) -> Result<Self, String> {
        let width = number(inputs, "width", 0.0, 20.0, 3000.0)?;
        let depth = number(inputs, "depth", 0.0, 20.0, 3000.0)?;
        let height = number(inputs, "height", 0.0, 5.0, 1000.0)?;
        let clearance = number(inputs, "clearance", 1.0, 0.0, 20.0)?;
        let wall = number(inputs, "wall", 1.2, 0.4, 10.0)?;
        let floor = number(inputs, "floor", 1.6, 0.4, 20.0)?;
        let corner = number(inputs, "corner", 4.0, 0.0, 50.0)?;
        let grid = match inputs["system"].as_str() {
            Some("exact") | None => None,
            Some("gridfinity") => Some(Grid::read(inputs, [width, depth], clearance)?),
            Some(_) => return Err("This version can't make that kind of organizer.".into()),
        };
        let (floor, corner) = match grid {
            Some(_) => (gridfinity::FLOOR, gridfinity::CORNER),
            None => (floor, corner),
        };
        let listed = inputs["items"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        if listed.is_empty() {
            return Err("Add something to the drawer first.".into());
        }
        if listed.len() > MOST_ITEMS {
            return Err(format!("A drawer can hold {MOST_ITEMS} parts at most."));
        }
        let mut items = listed
            .iter()
            .map(|item| Item::read(item, wall, grid.is_some()))
            .collect::<Result<Vec<_>, _>>()?;
        let mut ids = HashSet::new();
        if !items.iter().all(|item| ids.insert(item.id.as_str())) {
            return Err("Two items in this drawer are the same one.".into());
        }
        let cells: usize = items
            .iter()
            .map(|item| item.form.columns * item.form.rows)
            .sum();
        if cells > MOST_CELLS_IN_ALL {
            return Err(format!(
                "That is {cells} compartments and pockets. Use at most {MOST_CELLS_IN_ALL} in a drawer."
            ));
        }
        let (room, offset) = match &grid {
            Some(grid) => (grid.room(), grid.offset),
            None => (
                [width - 2.0 * clearance, depth - 2.0 * clearance],
                [clearance; 2],
            ),
        };
        for item in &items {
            let far = [item.at[0] + item.form.width, item.at[1] + item.form.depth];
            if far[0] > room[0] + SLACK || far[1] > room[1] + SLACK {
                return Err(format!("{} sticks out of the drawer.", item.label));
            }
            let top = item.form.height
                + grid.as_ref().map_or(0.0, |grid| {
                    grid.lift()
                        + if item.lipped(grid) {
                            gridfinity::LIP_HEIGHT
                        } else {
                            0.0
                        }
                });
            if top > height + SLACK {
                return Err(format!(
                    "{} comes up to {top:.1} mm, and the drawer is {height:.1} mm high.",
                    item.label
                ));
            }
        }
        for (i, a) in items.iter().enumerate() {
            for b in &items[i + 1..] {
                let over = |axis: usize, (a_size, b_size): (f64, f64)| {
                    (a.at[axis] + a_size).min(b.at[axis] + b_size) - a.at[axis].max(b.at[axis])
                };
                if over(0, (a.form.width, b.form.width)) > SLACK
                    && over(1, (a.form.depth, b.form.depth)) > SLACK
                {
                    return Err(format!("{} and {} overlap.", a.label, b.label));
                }
            }
        }
        for item in &mut items {
            item.at = [item.at[0] + offset[0], item.at[1] + offset[1]];
        }
        Ok(Self {
            wall,
            floor,
            corner,
            grid,
            items,
        })
    }
}

/// What the layout makes, in the order of the step's outputs: what each part is known by through edits, and what it is
/// called when it is new.
pub fn parts(inputs: &Value) -> Result<Vec<(String, String)>, String> {
    let layout = Layout::read(inputs)?;
    let plates = layout.grid.as_ref().map_or(0, Grid::plates);
    Ok(layout
        .items
        .into_iter()
        .map(|item| (item.id, item.label))
        .chain((1..=plates).map(|i| (format!("{PLATES}{i}"), "Baseplate".to_owned())))
        .collect())
}

/// Every part, under its output's name.
pub(crate) fn build(ctx: &Context<'_>) -> Result<BTreeMap<String, Shape>, StepError> {
    let layout = Layout::read(&ctx.feature["inputs"]).map_err(failed)?;
    let names: Vec<&str> = ctx.feature["outputs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let plates = layout.grid.as_ref().map_or(0, Grid::plates);
    if names.len() != layout.items.len() + plates {
        return Err(failed("This organizer's parts and its layout don't match."));
    }
    let mut made = BTreeMap::new();
    let (items, tiles) = names.split_at(layout.items.len());
    if let Some(grid) = &layout.grid {
        for (i, name) in tiles.iter().enumerate() {
            let tile = built(format!("{i} {grid:?}"), [0.0; 3], || grid.plate(i))?;
            made.insert((*name).to_owned(), Rc::new(tile));
        }
    }
    let lift = layout.grid.as_ref().map_or(0.0, Grid::lift);
    for (name, item) in items.iter().zip(&layout.items) {
        let form = &item.form;
        let middle = [
            item.at[0] + form.width / 2.0,
            item.at[1] + form.depth / 2.0,
            lift,
        ];
        let part =
            built(layout.key(form), middle, || layout.item(form)).map_err(|error| StepError {
                message: format!("{}: {}", item.label, error.message),
                ..error
            })?;
        made.insert((*name).to_owned(), Rc::new(part));
    }
    Ok(made)
}

thread_local! {
    /// The parts built lately, by everything that shapes them. A plan being laid out is built again at every change, and
    /// nearly all of it is as it was.
    static BUILT: RefCell<HashMap<String, Solid>> = RefCell::new(HashMap::new());
}

/// The part known by `key`, put at `at`: one built before, or `make`'s.
fn built(
    key: String,
    at: [f64; 3],
    make: impl FnOnce() -> Result<Solid, StepError>,
) -> Result<Solid, StepError> {
    if let Some(placed) = BUILT.with_borrow(|all| all.get(&key).map(|shape| moved(shape, at))) {
        return placed;
    }
    let shape = make()?;
    let placed = moved(&shape, at)?;
    BUILT.with_borrow_mut(|all| {
        // ponytail: emptied whole when full; drop the oldest first if that ever shows.
        if all.len() >= 3 * MOST_ITEMS {
            all.clear();
        }
        all.insert(key, shape);
    });
    Ok(placed)
}

fn moved(shape: &occt::Shape, by: [f64; 3]) -> Result<Solid, StepError> {
    occt::transform_shape(shape, &occt::trsf_translation(&by), false).map_err(kernel)
}

/// `block` with `tools` taken from it, each open only through a flat face it ends flush with (`occt::sink_pockets`).
fn sink(block: &occt::Shape, tools: &[Solid]) -> Result<Solid, StepError> {
    let mut list = occt::shapes_new();
    for tool in tools {
        occt::shapes_push(list.pin_mut(), tool);
    }
    occt::sink_pockets(block, &list).map_err(kernel)
}

/// A rounded box centred on Z, standing on `z`.
fn rounded(size: [f64; 2], radius: f64, z: f64, top: f64) -> Result<Solid, StepError> {
    let [w, d] = size;
    if radius < 0.05 {
        return cuboid([-w / 2.0, -d / 2.0, z], [w / 2.0, d / 2.0, top]);
    }
    occt::rounded_loft(&[w, d, radius, z, w, d, radius, top]).map_err(kernel)
}

/// The profile of points (front to back, up), as a bar along X centred on 0.
fn bar(points: &[[f64; 2]], length: f64) -> Result<Solid, StepError> {
    let flat: Vec<f64> = points.iter().flatten().copied().collect();
    let profile = occt::polygon_profile(&flat, length).map_err(kernel)?;
    // Profile x, y and its length along z turned to y, z and x: a third of a turn about (1, 1, 1).
    let turn = occt::trsf_rotation(&[0.0; 3], &[1.0; 3], 2.0 * PI / 3.0).map_err(kernel)?;
    let along = occt::transform_shape(&profile, &turn, true).map_err(kernel)?;
    moved(&along, [-length / 2.0, 0.0, 0.0])
}

impl Layout {
    /// Everything that shapes an item of this form.
    fn key(&self, form: &Form) -> String {
        let grid = self.grid.as_ref().map(|grid| (grid.lip, grid.magnets));
        format!("{:?}", (form, self.wall, self.floor, self.corner, grid))
    }

    /// An item centred on X and Y, standing on z = 0.
    fn item(&self, form: &Form) -> Result<Solid, StepError> {
        let lip = match (&self.grid, &form.kind) {
            (Some(grid), Kind::Bin { .. }) if grid.lip => gridfinity::LIP_HEIGHT,
            _ => 0.0,
        };
        let block = match &self.grid {
            Some(grid) => grid.block(form, form.height + lip)?,
            None => rounded([form.width, form.depth], self.corner, 0.0, form.height)?,
        };
        let mut made = match &form.kind {
            Kind::Bin { .. } => self.bin(form, block, lip)?,
            Kind::Holder { .. } => self.holder(form, &block)?,
        };
        if let Kind::Bin { labels, .. } = &form.kind {
            made = self.labelled(form, made, labels)?;
        }
        if !occt::is_valid(&made).map_err(kernel)? || occt::solid_count(&made) != 1 {
            return Err(failed(
                "These sizes don't make one solid part. Try a larger one, or fewer compartments.",
            ));
        }
        Ok(made)
    }

    /// How far a label ledge comes out from the back of its compartment.
    fn ledge(&self, form: &Form) -> f64 {
        let [_, d] = form.cell(self.wall);
        12.0_f64
            .min(d * 0.4)
            .min(form.height - self.floor - LEDGE - 2.0)
    }

    /// The ledges' labels, engraved: as large as fits the ledge.
    fn labelled(
        &self,
        form: &Form,
        mut made: Solid,
        labels: &[String],
    ) -> Result<Solid, StepError> {
        let [w, d] = form.cell(self.wall);
        let reach = self.ledge(form);
        let centres = form.centres(self.wall);
        // The back row first, each from the left.
        let places = centres.chunks(form.columns).rev().flatten();
        for (text, [x, y]) in labels.iter().zip(places) {
            if text.is_empty() {
                continue;
            }
            // Letters are about 0.65 of their height wide.
            let height = (reach * 0.6).min(w * 0.9 / (0.65 * text.chars().count() as f64));
            if height < 2.0 {
                return Err(failed(format!("“{text}” is too long for its ledge.")));
            }
            let at = [*x, y + (d - reach) / 2.0, form.height];
            let face = occt::PlaneFrame {
                planar: true,
                center: at,
                normal: [0.0, 0.0, 1.0],
                area: w * reach,
                origin: at,
                x_dir: [1.0, 0.0, 0.0],
                y_dir: [0.0, 1.0, 0.0],
                uv: [-w / 2.0, w / 2.0, -reach / 2.0, reach / 2.0],
            };
            made = crate::text::label(&made, &face, text, height, 0.6, [0.0; 2], false)
                .map_err(failed)?;
        }
        Ok(made)
    }

    /// A bin from its block, which stands `lip` over its own height.
    fn bin(&self, form: &Form, block: Solid, lip: f64) -> Result<Solid, StepError> {
        let Kind::Bin {
            scoop,
            notch,
            ledge,
            ..
        } = form.kind
        else {
            unreachable!("only a bin is built as one");
        };
        let (floor, top) = (self.floor, form.height);
        let room = top - floor;
        if room < 1.0 {
            return Err(failed(format!(
                "It has to be at least {:.1} mm high over a {floor:.1} mm floor.",
                floor + 1.0
            )));
        }
        let [w, d] = form.cell(self.wall);
        // What is taken away for one compartment, flush with the top.
        let mut hollow = rounded([w, d], self.corner - self.wall, floor, top)?;
        let mut kept = Vec::new();
        if scoop {
            // A quarter round along the front, for a finger to slide things up and out.
            let radius = (room * 0.5).min(d * 0.5).min(20.0);
            let front = -d / 2.0;
            let corner = cuboid(
                [-w, front - 1.0, floor - 1.0],
                [w, front + radius, floor + radius],
            )?;
            let round = occt::make_cylinder_on(
                &[-w - 1.0, front + radius, floor + radius],
                &[1.0, 0.0, 0.0],
                radius,
                2.0 * w + 2.0,
            )
            .map_err(kernel)?;
            kept.push(cut(&corner, &[round])?);
        }
        if ledge {
            // Across the back at the rim, its underside at 45° so it prints without support.
            let reach = self.ledge(form);
            if reach < 4.0 {
                return Err(failed("It is too small for a label ledge."));
            }
            let (back, under) = (d / 2.0, top - LEDGE);
            kept.push(bar(
                &[
                    [back - reach, under],
                    [back + 1.0, under - reach - 1.0],
                    [back + 1.0, top + 1.0],
                    [back - reach, top + 1.0],
                ],
                2.0 * w,
            )?);
        }
        for solid in kept {
            hollow = cut(&hollow, &[solid])?;
        }
        let centres = form.centres(self.wall);
        let mut hollows = centres
            .iter()
            .map(|[x, y]| moved(&hollow, [*x, *y, 0.0]))
            .collect::<Result<Vec<_>, _>>()?;
        let mut made = block;
        if let (Some(grid), true) = (&self.grid, lip > 0.0) {
            made = sink(&made, &[grid.opening(form)?])?;
            hollows = grid.under_lip(form, self.wall, hollows)?;
        }
        made = sink(&made, &hollows)?;
        if notch {
            // A finger's way in through the front wall, round at the bottom.
            let wide = (w * 0.6).min(24.0).min(room);
            let deep = (room * 0.5).clamp(wide / 2.0, 22.0_f64.max(wide / 2.0));
            // Taller than it is wide whatever its size, and out over the rim.
            let tall = deep + wide + lip;
            // Through the front wall, and the lip where that is thicker.
            let thick = if lip > 0.0 {
                self.wall.max(2.6)
            } else {
                self.wall
            };
            let slot = occt::pill(wide, tall, thick + 2.0).map_err(kernel)?;
            let up = occt::trsf_rotation(&[0.0; 3], &[1.0, 0.0, 0.0], PI / 2.0).map_err(kernel)?;
            let slot = occt::transform_shape(&slot, &up, true).map_err(kernel)?;
            let front = -form.depth / 2.0 + thick + 1.0;
            let slots = centres[..form.columns]
                .iter()
                .map(|[x, _]| moved(&slot, [*x, front, top - deep + tall / 2.0]))
                .collect::<Result<Vec<_>, _>>()?;
            made = cut(&made, &slots)?;
        }
        Ok(made)
    }

    /// A holder from its block.
    fn holder(&self, form: &Form, block: &occt::Shape) -> Result<Solid, StepError> {
        let Kind::Holder {
            pocket,
            size,
            depth,
            clearance,
        } = form.kind
        else {
            unreachable!("only a holder is built as one");
        };
        let top = form.height;
        // A lying pocket is half round, and its clearance goes below it too.
        let depth = match pocket {
            Pocket::Lying | Pocket::LyingAcross => depth + clearance / 2.0,
            _ => depth,
        };
        // Under a pocket there is a floor to stand on, and in Gridfinity the feet under that.
        let (base, least) = match self.grid {
            Some(_) => (gridfinity::FOOT_HEIGHT, 0.8),
            None => (0.0, self.floor.min(0.8)),
        };
        if top - depth < base + least - 1e-6 {
            return Err(failed(format!(
                "Pockets {depth:.1} mm deep need it at least {:.1} mm high.",
                depth + base + least
            )));
        }
        let [a, b] = size.map(|side| side + clearance);
        let rod = |from: [f64; 3], along: [f64; 3], across: f64, length: f64| {
            occt::make_cylinder_on(&from, &along, across / 2.0, length).map_err(kernel)
        };
        // A lying one's upper half is over the top, where there is nothing to take away.
        let above = cuboid([-a, -b, top], [a, b, top + a + b])?;
        let pocket = match pocket {
            Pocket::Round => rod([0.0, 0.0, top - depth], [0.0, 0.0, 1.0], a, depth)?,
            Pocket::Lying => {
                let whole = rod([0.0, -b / 2.0, top], [0.0, 1.0, 0.0], a, b)?;
                cut(&whole, &[above])?
            }
            Pocket::LyingAcross => {
                let whole = rod([-a / 2.0, 0.0, top], [1.0, 0.0, 0.0], b, a)?;
                cut(&whole, &[above])?
            }
            Pocket::Rect => cuboid([-a / 2.0, -b / 2.0, top - depth], [a / 2.0, b / 2.0, top])?,
        };
        let pockets = form
            .centres(self.wall)
            .into_iter()
            .map(|[x, y]| moved(&pocket, [x, y, 0.0]))
            .collect::<Result<Vec<_>, _>>()?;
        sink(block, &pockets)
    }
}
