//! The Gridfinity side of an organizer: bins on 42 mm feet with a stacking lip, and the baseplate they stand in, in
//! tiles that fit the printer. The profiles are those of kennetek's gridfinity-rebuilt-openscad (`standard.scad` and
//! `gridfinity-baseplate.scad`), so what is made here goes with other people's.

use super::{Form, Solid, moved, number, rounded, sink};
use crate::accessories::cuboid;
use crate::rebuild::{StepError, failed, kernel};
use serde_json::Value;

/// A cell's side, and the height everything is a multiple of.
pub(super) const CELL: f64 = 42.0;
pub(super) const UNIT: f64 = 7.0;
/// What a part is smaller than its cells by.
pub(super) const GAP: f64 = 0.5;
pub(super) const CORNER: f64 = 3.75;
/// How high a bin's floor is: its feet and the bridge over them.
pub(super) const FLOOR: f64 = 7.0;
/// A foot, from the bottom up: how far it is in from the cell's own side, and the height.
const FOOT: [[f64; 2]; 4] = [[2.95, 0.0], [2.15, 0.8], [2.15, 2.6], [0.0, FOOT_HEIGHT]];
pub(super) const FOOT_HEIGHT: f64 = 4.75;
/// A baseplate's pocket, the same way, above its bottom: 0.35 mm straight, then the profile, which would be one whole cell
/// wide at 5 mm. The plate stops short of that: its ridges are 0.7 mm wide instead of too thin to print, and 0.1 mm under
/// a part that bridges two cells, which so stands in its pockets and not on the ridge.
const POCKET: [[f64; 2]; 5] = [
    [2.85, 0.0],
    [2.85, 0.35],
    [2.15, 1.05],
    [2.15, 2.85],
    [0.35, PLATE],
];
const PLATE: f64 = 4.65;
/// The lip's inside, above the bin's own height, which a foot sits in; cut off where it is 0.6 mm thick.
const LIP: [[f64; 2]; 4] = [[2.6, 0.0], [1.9, 0.7], [1.9, 2.5], [0.6, LIP_HEIGHT]];
pub(super) const LIP_HEIGHT: f64 = 3.8;
/// Magnets 6 × 2 mm, 13 mm either way from a cell's middle, and what is left under them in the baseplate.
const MAGNET: [f64; 2] = [6.5, 2.4];
const MAGNET_AT: f64 = 13.0;
const UNDER_MAGNET: f64 = 0.8;

#[derive(Debug)]
pub(super) struct Grid {
    /// Cells side to side and front to back.
    cells: [usize; 2],
    /// Where the first one's corner is in the drawer: they stand in the middle of it.
    pub(super) offset: [f64; 2],
    /// The strip left over on each side, which the baseplate fills.
    margin: [f64; 2],
    bed: [f64; 2],
    pub(super) lip: bool,
    pub(super) magnets: bool,
    baseplate: bool,
}

/// A baseplate's tile: its first cell and the one after its last, each way.
struct Tile {
    from: [usize; 2],
    to: [usize; 2],
}

/// `count` cells shared out over as few tiles as fit `bed`, with `margin` on the outside of the first and last.
fn split(count: usize, margin: f64, bed: f64) -> Option<Vec<[usize; 2]>> {
    (1..=count)
        .map(|tiles| {
            (0..tiles)
                .map(|i| [i * count / tiles, (i + 1) * count / tiles])
                .collect::<Vec<_>>()
        })
        .find(|tiles| {
            tiles.iter().all(|[from, to]| {
                let ends = u8::from(*from == 0) + u8::from(*to == count);
                (to - from) as f64 * CELL + f64::from(ends) * margin <= bed + 1e-6
            })
        })
}

impl Grid {
    pub(super) fn read(inputs: &Value, drawer: [f64; 2], clearance: f64) -> Result<Self, String> {
        let cells = drawer.map(|side| ((side - 2.0 * clearance) / CELL + 1e-6).floor() as usize);
        if cells.contains(&0) {
            return Err("The drawer is too small for a 42 mm Gridfinity cell.".into());
        }
        let on = |key: &str| inputs[key] == true;
        let left = |axis: usize| drawer[axis] - cells[axis] as f64 * CELL;
        let strip = |axis: usize| {
            if on("fill") {
                (left(axis) / 2.0 - clearance).max(0.0)
            } else {
                0.0
            }
        };
        let grid = Self {
            cells,
            offset: [left(0) / 2.0, left(1) / 2.0],
            margin: [strip(0), strip(1)],
            bed: [
                number(inputs, "bed_width", 256.0, 50.0, 2000.0)?,
                number(inputs, "bed_depth", 256.0, 50.0, 2000.0)?,
            ],
            lip: on("lip"),
            magnets: on("magnets"),
            baseplate: on("baseplate"),
        };
        if grid.baseplate && grid.tiles().is_none() {
            return Err("The print bed is too small for a piece of this baseplate.".into());
        }
        Ok(grid)
    }

    /// How high bins stand: on the drawer's floor, in a baseplate open to it, or over the plate's own magnets.
    pub(super) fn lift(&self) -> f64 {
        if self.baseplate && self.magnets {
            MAGNET[1] + UNDER_MAGNET
        } else {
            0.0
        }
    }

    pub(super) fn room(&self) -> [f64; 2] {
        self.cells.map(|count| count as f64 * CELL)
    }

    fn tiles(&self) -> Option<Vec<Tile>> {
        let across = split(self.cells[0], self.margin[0], self.bed[0])?;
        let along = split(self.cells[1], self.margin[1], self.bed[1])?;
        Some(
            along
                .iter()
                .flat_map(|y| {
                    across.iter().map(move |x| Tile {
                        from: [x[0], y[0]],
                        to: [x[1], y[1]],
                    })
                })
                .collect(),
        )
    }

    /// How many parts the baseplate comes in.
    pub(super) fn plates(&self) -> usize {
        if self.baseplate {
            self.tiles().map_or(0, |tiles| tiles.len())
        } else {
            0
        }
    }

    /// The baseplate's piece number `i`, where it lies in the drawer.
    pub(super) fn plate(&self, i: usize) -> Result<Solid, StepError> {
        let Tile { from, to } = self
            .tiles()
            .and_then(|tiles| tiles.into_iter().nth(i))
            .ok_or_else(|| failed("The baseplate has no such piece."))?;
        let lift = self.lift();
        let top = lift + PLATE;
        let room = self.room();
        let whole = rounded(
            [
                room[0] + 2.0 * self.margin[0],
                room[1] + 2.0 * self.margin[1],
            ],
            4.0,
            0.0,
            top,
        )?;
        let whole = moved(&whole, [room[0] / 2.0, room[1] / 2.0, 0.0])?;
        // Past the plate's own side on the outside, so that is what ends it there.
        let side = |axis: usize, at: usize| {
            let edge = at as f64 * CELL;
            if at == 0 {
                edge - self.margin[axis] - 1.0
            } else if at == self.cells[axis] {
                edge + self.margin[axis] + 1.0
            } else {
                edge
            }
        };
        let bounds = cuboid(
            [side(0, from[0]), side(1, from[1]), -1.0],
            [side(0, to[0]), side(1, to[1]), top + 1.0],
        )?;
        let plate = common(&[bounds], &whole)?;
        // Open to the drawer's floor without magnets, which need something under them.
        let mut pocket = profile([CELL; 2], 4.0, &POCKET, lift)?;
        if lift > 0.0 {
            pocket = join(&pocket, &magnets(lift - MAGNET[1], MAGNET[1] + 0.1)?)?;
        }
        let mut pockets = Vec::new();
        for y in from[1]..to[1] {
            for x in from[0]..to[0] {
                let middle = [(x as f64 + 0.5) * CELL, (y as f64 + 0.5) * CELL, 0.0];
                pockets.push(moved(&pocket, middle)?);
            }
        }
        let made = sink(&plate, &pockets)?;
        moved(&made, [self.offset[0], self.offset[1], 0.0])
    }

    /// A bin or holder before its inside is cut: its feet with their magnets' holes, and the body over them up to `top`.
    pub(super) fn block(&self, form: &Form, top: f64) -> Result<Solid, StepError> {
        let body = rounded([form.width, form.depth], CORNER, FOOT_HEIGHT, top)?;
        let mut foot = profile([CELL - GAP; 2], CORNER, &FOOT, 0.0)?;
        if self.magnets {
            foot = sink(&foot, &magnets(0.0, MAGNET[1])?)?;
        }
        let feet = cells_of(form)
            .into_iter()
            .map(|middle| moved(&foot, middle))
            .collect::<Result<Vec<_>, _>>()?;
        join(&body, &feet)
    }

    /// The inside of a bin's lip, cut for the foot of another.
    pub(super) fn opening(&self, form: &Form) -> Result<Solid, StepError> {
        profile([form.width, form.depth], CORNER, &LIP, form.height)
    }

    /// A bin's compartments under its lip: where that is wider than the wall, with a 45° slope for it to print on. They
    /// end 0.1 mm inside the lip's narrowest, where the two would meet in an edge as sharp as a knife.
    pub(super) fn under_lip(
        &self,
        form: &Form,
        wall: f64,
        hollows: Vec<Solid>,
    ) -> Result<Vec<Solid>, StepError> {
        let narrow = LIP[0][0] + 0.1;
        let out = narrow - wall;
        if out < 0.05 {
            return Ok(hollows);
        }
        let inside = [
            [wall, FLOOR],
            [wall, form.height - out],
            [narrow, form.height],
        ];
        let slope = profile([form.width, form.depth], CORNER, &inside, 0.0)?;
        Ok(vec![common(&hollows, &slope)?])
    }
}

/// The middle of each cell under a part, about the part's own.
fn cells_of(form: &Form) -> Vec<[f64; 3]> {
    let count = |side: f64| ((side + GAP) / CELL).round() as usize;
    let (across, along) = (count(form.width), count(form.depth));
    let at = |i: usize, count: usize| (i as f64 - (count as f64 - 1.0) / 2.0) * CELL;
    (0..along)
        .flat_map(|y| (0..across).map(move |x| [at(x, across), at(y, along), 0.0]))
        .collect()
}

/// A solid `size` at its widest whose side follows `rows` of [how far in, height], from `z` up.
fn profile(size: [f64; 2], corner: f64, rows: &[[f64; 2]], z: f64) -> Result<Solid, StepError> {
    let sections: Vec<f64> = rows
        .iter()
        .flat_map(|[inside, height]| {
            [
                size[0] - 2.0 * inside,
                size[1] - 2.0 * inside,
                corner - inside,
                z + height,
            ]
        })
        .collect();
    occt::rounded_loft(&sections).map_err(kernel)
}

/// A cell's four magnet holes.
fn magnets(z: f64, height: f64) -> Result<Vec<Solid>, StepError> {
    [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]]
        .iter()
        .map(|[x, y]| {
            let at = [x * MAGNET_AT, y * MAGNET_AT, z];
            occt::make_cylinder_on(&at, &[0.0, 0.0, 1.0], MAGNET[0] / 2.0, height).map_err(kernel)
        })
        .collect()
}

/// One solid of `body` and the `others` that touch it.
fn join(body: &occt::Shape, others: &[Solid]) -> Result<Solid, StepError> {
    let mut list = occt::shapes_new();
    for other in others {
        occt::shapes_push(list.pin_mut(), other);
    }
    let made = occt::combine(0, body, &list, 0.0).map_err(kernel)?;
    occt::unify(&made).map_err(kernel)
}

/// The part of `solids`, which stand apart from each other, inside `within`.
fn common(solids: &[Solid], within: &occt::Shape) -> Result<Solid, StepError> {
    let mut list = occt::shapes_new();
    for solid in solids {
        occt::shapes_push(list.pin_mut(), solid);
    }
    let all = occt::shapes_compound(&list);
    let mut tool = occt::shapes_new();
    occt::shapes_push(tool.pin_mut(), within);
    let made = occt::combine(2, &all, &tool, 0.0).map_err(kernel)?;
    if occt::solid_count(&made) == 0 {
        return Err(failed("These sizes leave nothing to build."));
    }
    Ok(made)
}
