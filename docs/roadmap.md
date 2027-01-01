# Roadmap: SimpleCAD 0.13.0

Parts that go together by themselves, previews everywhere, fewer clicks and a faster program, inside 0.10's frame (rail,
inspector, slim top bar). What each phase was checked with, and the timings, are in
[specs/test-plan.md](specs/test-plan.md) under "UX overhaul". 0.10.0's phases are in this file's history (`0cd59e4`).

## Standing decisions

- Work is on branch `ux-overhaul`, one commit per phase. Merging, pushing, release tags and publishing each need a new
  request; a green `release.yml` dry run comes before any tag.
- **Old projects open and rebuild as they did**, checked against a 0.12.1 record of every Desktop project after each
  phase that touches the engine. Stack, Align and joints save as the step kinds 0.12.1 knows; only a lid, cap, base or
  plug adds one (`fitted_part`), which older versions refuse to open.
- **A fix that changes what an existing step rebuilds to applies only to new steps**, chosen by a field the new
  step carries. Unmarked saved steps rebuild exactly as before.
- User projects are only ever read; every save in a test goes to a scratch folder.
- Accessible names are the window tests' contract: the rail keeps `toolbar "Modeling tools"` (with Undo and Redo), the
  top bar is `toolbar "Project"`, the open tool's panel is `region "Tool"`, and the bar under the model is
  `toolbar "Preview"`.
- Starting a tool, Enter and a click on empty space make what is shown; a tool with an error, or still building, is never
  applied by itself. Delete, export and overwrite keep their own buttons.

## Phases

| # | Phase | State |
|---|---|---|
| 1 | Speed probe and a record of 0.12.1 to compare with | done (`0cd59e4`) |
| 2 | App icon in the Simple Office family | done (`1107a7c`) |
| 3 | Text, joints and holes placed by dragging; From left and From bottom | done (`eda8d31`) |
| 4 | Every tool previews; one way to finish | done (`0dadc47`) |
| 5 | Stack and Align suggest the fit, and offer the joint | done (`29b3f06`) |
| 6 | Lids, caps, bases and plugs | done (`9dd64a8`) |
| 7 | Fewer clicks: names, likeliest tool first, keys, search by other words | done (`55616f2`) |
| 8 | Speed: the delete question, pointing, drawing, Undo on long histories | done (`d8ae5df`, `e29a0f4`) |
| 9 | README and pictures, changelog, this file | done |

## Since 0.13.0, not released

Drawer Organizer, on branch `drawer-organizer`. Every item is one of two kinds of part in the engine (`bin` and `holder`);
what they are for is a list in `app/src/shared/organizer.ts`, so a new item is one line there. Left out: a one-piece
insert, dragging bins in the 3D view itself, and dividers at uneven distances inside one bin.

## Not started

- Lids, caps, bases and plugs on sides that are not straight over the depth of the lip or recess.
- Extra sketch tools (polyline, centre rectangle, polygon, slot, point), suppressing a History step, lock and
  isolate, the import object picker, and diagnostic logging, none of them carried over from the Python app.
