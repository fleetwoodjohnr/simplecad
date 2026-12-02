# Roadmap: SimpleCAD 0.7.0

Cleanup, a simpler Stack / Align / Connect, the editing features users were missing, and the bugs behind them.
Requirements and their results are in [specs/test-plan.md](specs/test-plan.md). Update both with every commit.

## Standing decisions

- Work is on branch `v0.7`, in the one checkout of the repository. `v0.7` and the `legacy-python` tag may be pushed
  for CI and release dry runs. Merging, release tags, publishing and force-pushing each need a new request.
- Archived work from the removed worktrees and the 0.6.0 compatibility record are in `build/archive` (ignored by git).
- **Old projects open and edit in 0.7.0.** Files saved by 0.7.0 need not open in 0.4.4–0.6.0.
- **A fix that changes what an existing step rebuilds to applies only to new steps**, chosen by a field the new
  step carries. Unmarked saved steps rebuild exactly as before.
- The history failure that was reported happened with `Atlas Box.scad3` on an x86_64 Linux laptop.
- No ARM64 packages: nothing can validate them today.
- Python code is removed after the gaps this work needs are covered. It stays reachable at the tag
  `legacy-python`.
- User projects are only ever read; every save in a test goes to a scratch folder.

## Phases

| # | Phase | State |
|---|---|---|
| 1 | Baseline: tests, compatibility record, timings, reproductions | done except timings and memory (taken before the history change) |
| 2 | Repository cleanup: worktrees, one codebase, versions, docs, split `App.tsx` | done: one open tool; names, Stack & Place, keys, file actions, face-tool panels and Repair in their own files (1,711 lines left). The other tool panels move with the panel shell and the Stack, Align and Connect rebuild |
| 3 | History, empty project, grouped steps, delete, display modes, snapping, panels, threads on shells | in progress: deletion asks about dependents and leaves nothing broken (slow to ask on large projects: up to 8–24 s); view modes per part and project, X-ray while joining; snapping from exact geometry; one scroll area and pinned buttons in every panel; threads on shells check the wall, keep the hollow and say what to change; new projects start empty; history limit removed; 3,000 edits and their recovery fit in 4 GB; restart replays only the edits since a base; Move 2.5–3× faster in the engine; recovery follows replayed step IDs; a 3,000-edit snapshot takes 0.6 s. autosave and low-memory warnings; 3,000 mixed engine operations recover; one Undo for an action over several parts. Open: Undo is 203 ms at 3,000 edits (target 150) and untimed in the window, edit time still grows |
| 4 | Stack and Align as 0.2.0 worked; one Connect tool | in progress: Stack done (click where it goes; the contact face is chosen; several parts as one step); Align done (preview by pointing; sides, centres, spacing; one Undo). Connect done: one gallery (clips, hooks, pegs, rails, screws, hinges, threads), faces found, two-colour X-ray, joints placed by dragging or typing, rated, shown apart, and edited from History |
| 5 | Clipboard, holes, textures, colour, views, controls, measure | in progress: copy, cut, paste and duplicate done (between projects too); holes centred, placed and rated on flat faces (several per step) and round sides, snapping to the parts’ points; existing holes shown and edited, several at once, chosen from the model; textures on several faces, edited and removed from the face; part colours and opacity, in the 3MF too; parts and groups renamed in place; standard views, parallel view, Fit selection, grid and snap switches; Settings > Controls: every shortcut and mouse binding set, clashes named, profiles shared; Measure: hole-to-hole axis distance, distance between planes, edge and axis angles, ball radius; beginner walkthrough done (Thread only on a cylinder; a dimmed bar tool says why) |
| 6 | Acceptance tests, long session, performance | not started |
| 7 | Audit, changelog, report | not started (all work is already in one folder) |

## Not carried over from the Python app

Extra sketch tools (polyline, centre rectangle, polygon, slot, point), suppressing a History step, lock and
isolate, the import object picker, recent files, edit forms for some older step types, and diagnostic logging.
