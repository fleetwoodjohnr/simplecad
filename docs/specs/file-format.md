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
