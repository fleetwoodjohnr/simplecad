# Roadmap: SimpleCAD 0.9.0

A cleaner window (one slim top bar, a tool rail, an inspector), Stack and Align that open before anything is chosen, a
section view, a size readout, a start screen, a shortcut sheet, and three printable shapes (an accessory rail and a
slide switch's knob cap and guard). Requirements and results are in [specs/test-plan.md](specs/test-plan.md).

## Standing decisions

- Work is on branch `ui-overhaul`, one commit per phase. Merging, pushing, release tags and publishing each need a new
  request; a green `release.yml` dry run comes before any tag.
- **Old projects open and edit in 0.9.0.** Files with the new shape steps need not open in 0.8.0.
- **A fix that changes what an existing step rebuilds to applies only to new steps**, chosen by a field the new
  step carries. Unmarked saved steps rebuild exactly as before.
- User projects are only ever read; every save in a test goes to a scratch folder.
- Accessible names are the window tests' contract: the rail keeps `toolbar "Modeling tools"` (with Undo and Redo), the
  top bar is `toolbar "Project"`, and the open tool's panel is `region "Tool"` in the inspector.

## Phases

| # | Phase | State |
|---|---|---|
| 1 | Stack, Align and the other tools open before anything is chosen | done (`1270759`) |
| 2 | Accessory rail, knob cap and guard, saved shape profiles | done (`253a12c`) |
| 3 | Top bar, tool rail, inspector; panels leave the view | done (`fc9eada`) |
| 4 | Section view, size readout and resize, start screen with recent projects, shortcut sheet | done (`1510f16`) |
| 5 | Every rail tool and More entry checked in four states; outcome tests; Desktop projects old vs new; docs | done (`fac5306`) |
| 6 | Version, changelog, full gate, packages | done (`140456b`) |
| 7 | Extrude after a sketch, hiding the inspector, the section handle, Undo and Redo in the top bar, Align's chips, icons on every More entry, the window at 800x600, projects against 0.8.0 | done |

## Not carried over from the Python app

Extra sketch tools (polyline, centre rectangle, polygon, slot, point), suppressing a History step, lock and
isolate, the import object picker, edit forms for some older step types, and diagnostic logging.
