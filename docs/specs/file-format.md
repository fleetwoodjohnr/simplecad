# Project file format (`.scad3`)

A zip archive containing:

| Entry | Contents |
|---|---|
| `model.json` | The recipe: features, parameters, bodies, groups, history and diagnostics. Its `format` key is the format version |
| `geometry/<sha256>.brep` | Cached results, keyed by content hash. Optional: a missing or damaged entry is rebuilt from the recipe |
| `assets/<sha256>.brep` | Imported geometry that has no recipe. A file that was imported cannot be rebuilt without these |
| `thumbnail.png` | Preview image |

## Versions

| `format` | Change |
|---|---|
| 1 | One B-Rep per body |
| 2 | Content-addressed geometry cache, per-feature signatures |
| 3 | Saved history patches, compact saves |
| 4 | `move` may carry `axis` + `angle`; hinge and sliding-joint features |

0.9.0 adds three shape step types, with no format change (newer files need not open in older versions):

| Type | Inputs (mm unless said) |
|---|---|
| `accessory_rail` | `length`, `width`, `top_width`, `edge_depth`, `height`, `slot_spacing`, `slot_width`, `slot_depth`, `end_margin`, `screw_holes` (a count), `screw_diameter` |
| `switch_knob` | `lever_width`, `lever_thickness`, `socket_depth`, `clearance`, `width`, `depth`, `height`, `ridges` (a count) |
| `switch_guard` | `opening_width`, `opening_depth`, `height`, `wall`, `tab_length`, `tab_thickness`, `hole_diameter` |

A step stores the numbers, never the name of the profile they came from, so a file opens the same on any machine.
The rail's defaults are MIL-STD-1913: the profile from its Figure 1 ("Accessory Mounting Rail Profile", Rev. 10 July
1999, as on Wikimedia Commons, `File:M1913A_Rail_CrossSection.svg`), the slots (0.206 in wide, 0.394 in apart, 0.118 in
deep) from Wikipedia's "Picatinny rail". Weaver slots are 0.180 in, with no standard spacing (Shooting Times, "Rail
Crazy: Picatinny Rail Basics", 2010). The switch defaults are the UPS Atlas board's slide switch, measured from its STEP
model (`engine/scad/src/accessories.rs`).

### Architectural shapes in 0.12.0

These six steps use format 4. Lengths accept the usual expressions. Styles are part of the step type.

| Step | Inputs |
|---|---|
| `ornate_frame` | `photo_width`, `photo_height`, `border`, `thickness`, `recess`, `relief`. Subtract 6 mm from each photo dimension for the opening and add 0.5 mm for the rear pocket. Border runs from the opening to the outside edge. |
| `scroll_corner`, `floral_corner` | `size`, `thickness`, `relief`, `corner` (top_left, top_right, bottom_left or bottom_right viewed from +Z) |
| `ornate_molding` | `length`, `width`, `thickness`, `relief`, `spacing`. Round length divided by spacing to the nearest whole repeat, with at least one. |
| `ionic_pillar`, `ornate_pillar` | `height`, `diameter`, `base_width`, `flutes` (integer). The ornate style also uses `foot_diameter` and `relief`. |

Thickness excludes the raised design. Relief controls the height of the curved profile before smoothing.
Pillar height includes the base and capital.

### Text placed in 0.13.0

A `text` step made in 0.13.0 or later carries `pivot: "middle"`: `rotation` turns the letters about their own middle,
which sits at the face's middle plus `offset_x` and `offset_y`. Without it, they turn about the start of the first letter's
baseline, as before, so saved text rebuilds as it was. The format number stays 4.

### Fitted parts in 0.13.0

A `fitted_part` step makes a new part that fits a face of another, and rebuilds with it. 0.12.1 and older refuse a file
that has one. The format number stays 4.

| Input | Meaning |
|---|---|
| `style` | `lid` (cover, lip inside the opening), `cap` (cover, skirt outside), `base` (plate with a recess) or `plug` (fills a hole or pocket, optional flange) |
| `thickness`, `depth`, `wall` | The cover, floor or flange; how far the lip, skirt, recess or plug goes; the lip's or skirt's wall, the base's border, or how far the flange reaches |
| `clearance`, `clearance_preset` | The whole gap across the fit, and the fit it was read from |

The sides the part fits must be straight over `depth`; a step on any other face fails with the reason.

### Drawer organizers

A `drawer_organizer` step holds a drawer and everything laid out in it, and makes one body for each item, then one for
each piece of the baseplate. 0.13.0 and older refuse a file that has one. The format number stays 4. All lengths are
numbers in mm, never expressions: the plan has to draw them.

| Input | Meaning |
|---|---|
| `system` | `exact` (parts of any size) or `gridfinity` (whole 42 mm cells, 7 mm of height at a time) |
| `width`, `depth`, `height` | The drawer's inside. Its front left corner is the model's origin. |
| `clearance`, `gap` | Free all round the outside; the gap the plan leaves between neighbours, which the engine doesn't read |
| `wall`, `floor`, `corner` | Of every part. Gridfinity has its own floor (7 mm) and corner radius (3.75 mm). |
| `lip`, `magnets`, `baseplate`, `fill`, `bed_width`, `bed_depth` | Gridfinity only: a stacking lip, holes for 6 × 2 mm magnets, the baseplate, whether it fills the strip left round the cells, and the bed its pieces fit |
| `items` | What is in the drawer, in the order of the step's outputs |

An item has `id`, `label`, `kind`, `x`, `y`, `width`, `depth`, `height`, `columns` and `rows`. `x` and `y` count from the
front left of the room left inside the clearance (in Gridfinity, of the cells, which stand in the middle of the drawer). In
Gridfinity, places and sizes are multiples of 42 and heights of 7; the part itself is 0.5 mm smaller than its cells.

- `bin`: `scoop`, `notch` and `ledge` (true or false), and `text` for the ledges, `|` between one compartment's and the next.
- `holder`: `pocket` (`round` standing, `lying` front to back, `lying_across` side to side, or `rect`), `across` and `along`
  (the thing's own size), `pocket_depth` and `clearance`. `tall` and `counted` are the plan's own notes.

`id` is what keeps an item the same part. Output ids come from it, not from the name, so a renamed part, or one later
steps use, follows its item through every edit. Baseplate pieces use `baseplate:1`, `baseplate:2` and so on.

## Rules

- **Old projects must open.** Every earlier format opens and edits in the current version. Newer files need not open
  in older versions (decided for 0.7.0).
- **A fix that changes what an existing step builds applies only to new steps**, chosen by a field the new step
  carries; its absence means the old behaviour, so saved projects rebuild exactly as before.
- **Migrations.** Reading v1–v3 needs no conversion step. If one is ever needed, convert the `model.json` payload
  when it is read (`engine/scad/src/project.rs`), keyed on the old `format`, with a fixture of that version.
- **Cached results** are keyed by `CACHE_VERSION`. Changing it makes every saved project rebuild from its recipe,
  which an import whose source file has moved cannot do. A test pins it.
- **Damage.** A file that is not a zip, or has an unreadable `model.json`, is refused with a reason. A damaged
  geometry entry is rebuilt from the recipe.
- **Unknown step types** are refused, never dropped.

## Compatibility checking

[test-plan.md](test-plan.md) describes `scripts/oracle.mjs`: it compares what two engine versions load, rebuild,
undo, redo and re-save for real projects, reading them only.
