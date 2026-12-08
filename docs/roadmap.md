# Roadmap: SimpleCAD 0.10.0

A Shapr3D-like finish (blue and cool greys, a gradient view, floating rail and inspector, new shape pictures), magnets
that land flush and a distance to retype, Stack beside or on top with the moving part's own point, text dragged across
its face, textures that show, and a knob cap and guard that fit themselves to an imported switch. Requirements and
results are in [specs/test-plan.md](specs/test-plan.md). 0.9.0's phases are in its history (`0f5262a`).

## Standing decisions

- Work is on branch `v0.10`, one commit per phase. Merging, pushing, release tags and publishing each need a new
  request; a green `release.yml` dry run comes before any tag.
- **Old projects open and edit in 0.10.0**, checked against a 0.9.0 record of every Desktop project. New work is saved
  as step kinds 0.9.0 knows where it can be (Fit to a switch is a Knob cap or Switch guard and a Rotate).
- **A fix that changes what an existing step rebuilds to applies only to new steps**, chosen by a field the new
  step carries. Unmarked saved steps rebuild exactly as before.
- User projects are only ever read; every save in a test goes to a scratch folder.
- Accessible names are the window tests' contract: the rail keeps `toolbar "Modeling tools"` (with Undo and Redo), the
  top bar is `toolbar "Project"`, and the open tool's panel is `region "Tool"` in the inspector.

## Phases

| # | Phase | State |
|---|---|---|
| 1 | Magnets land flush (exact boxes, a 10 px catch); a move's distance stays to retype | done (`a639175`) |
| 2 | Stack: Beside or On top, the moving part's point, line up with a click | done (`e36ef89`) |
| 3 | Text dragged across its face | done (`26a3842`) |
| 4 | Textures show in the Solid view; Face Texture only where it works | done (`954116b`) |
| 5 | Knob cap and guard fit themselves to a switch's lever | done (`aff9a4e`) |
| 6 | Atlas Box: a switch cap and guard for the UPS board, added with 0.9.0's engine (the user's file; no commit) | done |
| 7 | Shapr3D look: tokens, gradient view, floating rail and inspector, drawn shape icons (not pictures), README shots | done |
| 8 | Test plan, changelog, gate, old projects against 0.9.0; version 0.10.0, full suite, dry run | done |

## Not carried over from the Python app

Extra sketch tools (polyline, centre rectangle, polygon, slot, point), suppressing a History step, lock and
isolate, the import object picker, edit forms for some older step types, and diagnostic logging.
