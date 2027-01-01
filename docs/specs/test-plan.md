# Requirements, acceptance and results

State is one of **open**, **partial**, **done**. A requirement is **done** only after the test named for it has
run and passed; the test is named here when it does. Section numbers are the 0.7.0 brief's.

## Requirements

| § | Requirement | At 0.6.0 | State |
|---|---|---|---|
| 3 | One codebase, clean structure, one version source | a Python app beside the Electron app; a second version number at 0.4.4 | partial: `App.tsx` still holds several tool panels, and the final audit remains |
| 4 | Copy, cut, paste, duplicate | missing | done: `clipboard.rs`, `clipboard.spec.ts`; all 15 old projects copy and paste |
| 5 | Stack and Align as 0.2.0 | target-face dropdown; no line-up Align | done (`stack.rs`, `stack.spec.ts`, `align.spec.ts`, `lineUp.test.ts`); picking two particular edges to join isn't offered |
| 6 | One simple Connect tool, auto X-ray, editing, validation | three separate tools | partial: one Connect tool over the existing joints, faces found, two-colour X-ray (`connect.rs`, `connect.spec.ts`). Peg & hole, press fit, screws and hook & slot added; every type measured; joints placed by hand, rated and edited from History (`joint_spots.rs`, `jointSpots.test.ts`) |
| 7 | Contextual panels sized to content | fixed width, leftover height caps | done: `panels.spec.ts`. The remaining tool panels still live in `App.tsx` until Stack, Align and Connect are rebuilt |
| 8 | Edit, replace and remove face textures | parameters editable only | done: `textures.rs`, `textures.spec.ts` (acceptance row "Edit / remove a texture") |
| 9 | No history limit | 100 edits per session | partial: limit removed and growth cut; crash recovery still replays every edit; the 3,000-operation run and the window Undo timing are still to do |
| 10 | Threads on shelled cylinders | reported broken | done for new thread steps: `thread_shell.rs`, `thread.spec.ts`. The exact message you saw isn't known |
| 11 | Hole placement | planar faces only | done: `holes.rs`, `holes.spec.ts` (flat faces and round sides) |
| 12 | Move and edit existing holes | position and face fixed | done: `holes.spec.ts` (acceptance row "Move a hole; move several") |
| 13 | Custom keyboard and mouse controls | missing | done: `controls.spec.ts`, `controls.test.ts`; rebinding Cmd+Z, X, C, V and A on a Mac is not checked |
| 14 | Empty new project | opens with a box | done: `empty.spec.ts` |
| 15 | Snapping and measurement | partial | partial: snapping done (`snap_points.rs`, `snapping.test.ts`, `snapping.spec.ts`); holes, Stack and Connect will use it as they are built, and the measurement list is item 17 |
| 16 | Object colour | stored, never shown or edited | done: `appearance.rs`, `appearance.spec.ts` |
| 17 | X-ray and wireframe, per object and project | missing | done: `display.test.ts`, `display.spec.ts`. The five modes per part or several, and the project's from the toolbar; hiding is as before. View settings, hiding included, are not saved with the project |
| 18 | Reliable, atomic deletion | reported inconsistent | done: `delete_dependents.rs`, `delete.spec.ts`. The question appears in at most 0.2 s on large projects, and what each choice does follows (UX overhaul, phase 8) |
| 19 | Simpler workflows | | open. Noted for it: History's Edit looks clickable while the app is busy (e.g. while a restarted engine reloads) and silently does nothing |
| 20 | Real parametric features, shared infrastructure | | open |
| 21 | Performance, measured | | partial: history memory and save time (below) |
| 22 | Tests for every requirement | | open |
| 23 | Builds and workflows | Linux x86_64, Windows x86_64, macOS arm64 and x86_64 | open |

ARM64 for Linux and Windows is **not supported**: it is neither built nor validated.

## Acceptance tests

| Test | Expected | Automated by | State |
|---|---|---|---|
| Repository structure | one application codebase | `release.test.ts` (no removed paths); Python tree deleted, kept at `legacy-python` | done |
| Remove version folders | no active functionality lost | 24 worktrees archived and removed; Desktop projects match 0.6.0 (`oracle.mjs`); packaged window suite | done |
| Source references | none to removed paths | `release.test.ts` | done |
| Versions | synchronized | `release.test.ts` | done |
| Clean checkout build | builds from canonical source | fresh clone: `npm ci`, engine, app build, 61 vitest, 109 cargo (2026-11-29, Linux) | done |
| Copy/paste complex objects | independent, geometry and appearance kept | `clipboard.rs`, `clipboard.spec.ts` | pass |
| Stack onto an object | contact faces determined or picked in the view | `stack.rs` (10), `stack.spec.ts` (3) | done |
| Align several objects | 0.2.0-style flow | `align.spec.ts` (5), `lineUp.test.ts` (8), `line_up.rs` (2) | done |
| Activate Connect | participants go X-ray | `connect.spec.ts` (both parts X-ray, one colour each) | done |
| Preview a connector | placement and receiving geometry visible | `connect.spec.ts` | done for the existing joints |
| Confirm a connector | valid matching geometry | `connect.rs` (every clip and rail: both parts change, no overlap); hinge and thread tests as before | done for the existing joints |
| Cancel a connector | geometry and view settings unchanged | `connect.spec.ts` | done |
| Edit a connector | features regenerate | `connect.spec.ts` ("Place keeps the parts where they touch, is one Undo, and History edits it"; pegs and screws edited from History), `connect.rs` | done |
| Several connectors | placement and spacing correct | `joint_spots.rs`, `connect.spec.ts` ("pegs are placed, and History edits them…", several anchors by spacing, mirror and duplicate) | done |
| Resize panels | nothing clipped or wasted | `panels.spec.ts` (31 tools at 800×600, 1600×1000 and 200%; once at 3840×2160) | done |
| Edit / remove a texture | updates / face restored | `textures.rs`, `textures.spec.ts` ("Edit texture changes the step for every face it covers; Remove texture takes it off them all") | done |
| Thousands of operations | no history limit | `engine.test.ts` (250 edits, all undone and redone), `history.spec.ts`, `long_history.rs` (long mixed history keeps exact fingerprints), the probes `mixed.test.ts` (3,000 mixed operations against the engine) and `window-memory.spec.ts` (600 moves with an engine kill, in the window), written up in the Phase 3 sections. **Not run: 3,000 mixed operations through the window** | partial |
| Thread a shelled cylinder | internal and external valid | `thread_shell.rs` (12), `thread.spec.ts` (2) | done |
| Hole on a circular face | defaults to its centre | `holes.rs`, `holes.spec.ts` ("a hole on a round face goes in its middle, wherever the face was clicked") | done |
| Move a hole; move several | regenerates; spacing kept | `holes.spec.ts` ("holes are placed by dragging or typing, several in one step, and moved again from History"), `holes.rs` | done |
| Custom shortcuts and mouse | work and persist | `controls.test.ts` (26), `commands.test.ts` (26), `preferences.test.ts`, `controls.spec.ts` (9, including a restart with the same user data); rebinding Cmd+Z, X, C, V and A is **not checked on a Mac** | done on Linux; macOS menu open |
| New project | empty | `empty.spec.ts` (packaged app) | done |
| Measure hole centre to hole centre | exact, snapped | `snapping.spec.ts` ("circle centres are exact…"), `measure.rs` (axis distance of holes of different depth), `measure.spec.ts` | done |
| Object colours | independent, persist | `appearance.rs`, `appearance.spec.ts` (independent colours and opacity; kept through Undo, Redo and a restart; 3MF) | done |
| X-ray one object | others unchanged | `display.spec.ts` (packaged app) | done |
| Global wireframe | individual settings kept | `display.spec.ts`, `display.test.ts` | done |
| Delete complex objects | no input or state errors | `delete_dependents.rs` (arranged, combined, stacked, joined, hinged, imported, grouped, holed, shelled, textured, threaded and plane-referenced parts; History steps; a delete that fails), `delete.spec.ts` (packaged app), and a one-off probe on copies of 15 real projects | done |
| Undo / redo | geometry and state consistent | `history.spec.ts`, `long_history.rs` (the whole document compared at every undo and redo), `engine.test.ts`, `history.rs`; the 150 ms Undo target at 3,000 edits is met in the engine (105–136 ms; UX overhaul, phase 8) | done |
| Older project | opens and works | `scripts/oracle.mjs check` 15/15 PASS on every gate (all 15 of your projects, read-only), `old-hole.scad3` fixture in `holes.spec.ts`, `engine.spec.ts` fixtures | done |
| Packaged app | same behaviour as development | every window test runs against the packaged build (`SCAD_PACKAGED`, 224 on Linux); CI runs them on Windows, both Macs and Linux | done on Linux; CI for the rest |

Edge cases to cover as well: invalid geometry, conflicting shortcuts, deleted dependencies, large and imported
models, repeated undo/redo, and an interrupted connector.

## How to run

```sh
export OCCT_DIR=$HOME/.cache/simplecad-occt/8.0.1
(cd engine && cargo fmt --all --check && cargo clippy --locked --workspace --all-targets -- -D warnings \
  && cargo test --locked --workspace)
(cd app && npm run typecheck && npm test && npm run engine && npm run build)
```

Window tests run on an isolated X server, never the desktop display:

```sh
cd app && env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11 GDK_BACKEND=x11 SIMPLECAD_UPDATE_CHECK=0 \
  xvfb-run -a -s "-screen 0 1600x1000x24" npx playwright test
```

Compatibility, with a `scad` built from the version being compared against:

```sh
node scripts/oracle.mjs record <old-scad> <record-dir> <projects...>
node scripts/oracle.mjs check engine/target/release/scad <record-dir> <projects...>
```

Known quirks already present in the user's projects: UPS Atlas's import points at a moved STEP file (its saved
results are the only copy), Spondge Holder has a Combine that references a deleted body, and Addi Keychain has a
fillet that is too large.

## Results

### Baseline: 0.6.0 (`e938cd1`), 2026-11-29, Fedora 44 x86_64

| What | Result |
|---|---|
| `cargo fmt`, `clippy -D warnings`, `cargo test` | clean, all pass |
| `npm run typecheck`, `npm test` | clean, 54/54 |
| Window tests, isolated Xvfb | 119/119 |
| Compatibility record, 15 Desktop projects | recorded with no errors (`build/archive/oracle-0.6.0`, ignored by git) |

Reproduced:
- **History limit:** `MAX_EDITS = 100` refuses the 101st edit of a session.
- **Thread through a shell:** on a ⌀30 cylinder shelled to 1.5 mm, the automatic external thread cuts through the
  wall and the engine returns **2 solids** as a success. With a 3 mm wall both threads build in the engine; the
  reported refusal in the window is still to be reproduced.

### Phase 2: one codebase, 2026-11-29

| What | Result |
|---|---|
| `cargo fmt`, `clippy`, `cargo test` | clean, 109 pass |
| `npm run typecheck`, `npm test` | clean, 61/61 |
| `oracle.mjs check`, 15 projects | all stages match 0.6.0; originals' checksums unchanged |
| Packaged app (`npm run dist`), window tests | 119/119 |
| `build.mjs deb rpm appimage` (pinned nfpm and appimagetool) | RPM file list, dependencies and desktop entry identical to the released 0.6.0; sandbox helper setuid; AppImage window stays up |
| `npm audit --audit-level=high`, `cargo audit` | pass; 6 moderate advisories in `electron-builder` (build tool, not shipped) |

Not verified: Windows and macOS builds, installers, upgrade drills and `release.yml` itself. They need the branch
pushed.

### Phase 3, history, 2026-11-29

Cause of the reported failure: `MAX_EDITS = 100`. Removing it alone was not enough: each session state held its own
copy of the model. The engine process now keeps whole only the states within 25 of the shown one (plus the first and
newest), and rebuilds the others from the project's undo patches when they are reached. It records each state's undo
depth, because one session step can be several engine steps.

That also fixes a 0.6.0 bug: `save` counted session steps as engine steps, so undoing a move of several parts and
saving wrote some of them still moved.

Measured on a scratch copy of Atlas Box (558 steps), moving one body:

| | 0.6.0 | now |
|---|---|---|
| Edit 101 | refused | 600 of 600 made |
| Resident memory per edit | about 9.4 MB | about 2.1 MB |
| Step time, p50 at 300 edits | 264 ms | 132 ms |
| Saving, nothing changed | 8,037 ms | 249 ms |
| Saving after 300 edits | 27.9 s | not measured at 300 now; 6.3 s after 600 |

Saving now copies unchanged zip entries without recompressing them. The file grows about 166 KB per move, so the
cap for opening and recovering a saved project is raised from 256 MiB to 2 GiB (imports keep 256 MiB).

| Check | Result |
|---|---|
| `cargo fmt`, `clippy`, `cargo test` | clean, 109 pass |
| `npm run typecheck`, `npm test` | clean, 62/62 |
| `oracle.mjs check`, 15 projects | all match 0.6.0 |
| Window tests, window 25 (default) | 120/120 |
| Window tests with `SIMPLECAD_HISTORY_WINDOW=1` (before the cap change) | 120/120 |
| `history.spec.ts` against a one-entry-per-step version | fails, as it should |

Still to do for §9: recovery from the autosave plus the edits since it; the remaining memory and file growth per
move; the 3,000-operation run under a memory limit; the Undo timing gate on Wayland.

### Phase 3, history, second pass, 2026-11-29

**Where the growth came from:** every live Move saved a complete new copy of the moved body's geometry (replaying a
move already saved only its new placement). A live Move now does the same when the model already holds a blob that
the engine wrote from that exact geometry; the first move of a geometry still writes one
(`engine/scad/tests/move_storage.rs`).

**A branch bug in the first pass**, found by a new test: after Undo followed by new edits, a state rebuilt by Redo
could follow the replaced steps. States that can redo down a replaced branch are now never used to rebuild
forwards. `history.spec.ts` covers undo into a file's own history, edits made there, and 200-step random walks at
three window sizes; 5 of those walks fail without the fix. Its save checks fail against 0.6.0's session code
("saved at 2" is a millimetre off), which confirms the save bug named above.

300 moves of one body on a scratch copy of Atlas Box (engine process only):

| | first pass | now |
|---|---|---|
| New geometry copies in the file | 300 | 2 (one written, one placed copy at save) |
| Resident memory per edit | about 2.1 MB | about 0.75 MB |
| Step time, p50 at edit 300 | 132 ms | 67 ms |
| Autosave snapshot after 300 | 3,192 ms | 591 ms |
| File | 113 → 162 MB | 113 → 117 MB |
| Undo past the window (undos 26–100), p50 / p95 | 102 / 115 ms | 74 / 80 ms |

UPS Atlas past the window, first pass: p50 82 ms, p95 91 ms. The first rebuild after a long run takes about 0.6 s.
These are engine times; the click-to-frame gate in the window on Wayland has not been measured.

A 336 MB project (a test fixture with a 320 MB entry added) opens, takes an edit, autosaves, saves, quits and
reopens in the real window.

| Check | Result |
|---|---|
| `cargo fmt`, `clippy`, `cargo test` | clean, 110 pass |
| `npm run typecheck`, `npm test` | clean, 62/62 |
| `oracle.mjs check`, 15 projects | all match 0.6.0; originals unchanged |
| Packaged app, window tests including `history.spec.ts` | 130/130 |

### One folder, 2026-11-29

The two checkouts and the archive became one checkout on `v0.7`. In it, after a clean `npm ci` and engine build:
`cargo fmt` and `clippy` clean, 110 engine tests and 62/62 unit tests pass, the packaged app passes 130/130 window
tests, and `oracle.mjs check` passes 15/15 with the originals unchanged.

### Phase 3, recovery replay, 2026-11-29

After an engine restart, replayed fillets, chamfers, hinges, joins, threaded connections, constructions, face
patterns and section replacements looked their faces and edges up in the wrong model, with every part shown. Two new
tests in `history.spec.ts` failed first: one refused to replay, and one filleted a different edge without an error.
Each recovery step now records which bodies were hidden, and replay numbers faces and edges over the bodies being
rebuilt. Fixes 0.6.0. `history.spec.ts` 13/13, unit tests 62/62, typecheck clean.

Recovery still replays every edit of the session.

### Quit during a save, 2026-11-29

**An earlier "open finding" here was wrong.** It said quitting during a save left the process running, in 0.6.0 and
`v0.7`, possibly without writing the file. The test run had unsaved changes, so the app was showing its
"unsaved changes" box. That box blocks the main process, and nothing on the virtual display answered it. With the box
answered "Don't Save", the app exits in about 0.6 s; the unwritten file is what was chosen or what was still waiting
on the answer.

The probe did find a real bug: answering **Save** while a save was still running dropped the request, so the app
stayed open (the file was written). The page now waits until it is idle, saves and closes. The new test in
`saves.spec.ts` failed before the fix; `saves.spec.ts` and `recovery.spec.ts` pass 13/13. Not checked on a real
display.

### CI and release dry run, 2026-11-29

First `release.yml` dry run on `v0.7` (run 46331504166, commit `b069170`, nothing published):

| Job | Result |
| --- | --- |
| preflight, audit | passed |
| ubuntu-22.04: engine checks, unit tests, package | passed |
| macos-15 (arm64), macos-15-intel: engine checks, unit tests, package, window tests (no WebGL on Intel), upgrade drill from 0.4.4 and 0.5.1 | passed |
| windows-2025 | failed in `npm test`: the version check did not read CRLF line endings (fixed, `8b679b7`). Window tests and installer drill did not run |
| linux-window | failed before any test: `history.spec.ts` loaded the addon from `app/native`, which that job does not have |
| linux-packages, publish | skipped |

Fix for linux-window: a packaged run loads the packaged addon. Local, on `8b679b7` plus this fix: typecheck, 62 unit
tests, `npm run dist`, and 133/133 packaged window tests under Xvfb with `app/native` moved away.

Second dry run (46341595692, commit `0acf1da`): the CRLF and addon fixes held. Engine checks and unit tests passed
on all four builds. The only failing window test, on Linux, Windows (once; passed on retry) and both Macs, was the
new quit-during-save test: it pressed Save before its setup move had finished (a busy app ignores it), and it used
`Control+S` on macOS. The Windows installer drill did not run. Fixed in the test; 10/10 repeats locally.

Third dry run (46344622155, commit `1eb90cf`): Linux (build and window job) and Windows (engine, unit, window tests,
installer upgrade drill) passed. Both Macs failed one window test: after Quit, then Save in the unsaved-changes box,
the file was written but SimpleCAD stayed running without a window. A real bug: the box cancels the quit, and on a
Mac closing the last window does not quit. Fixed in the main process; only CI can confirm it.

### Phase 3, memory in long sessions, 2026-11-29

The earlier "0.75 MB per edit" was measured while forcing a collection after every edit. The app forced none: the
geometry is outside the JavaScript heap, so states the history let go stayed in memory. Measured on a scratch copy of
Atlas Box, moving one body, through `EngineDocument` and the real addon under `systemd-run -p MemoryMax=4G` with swap
off (probe `build/probe/replay.test.ts`, not in the repository):

| | before | now: a collection every 10th request or replayed edit |
|---|---|---|
| 3,000 live edits, nothing written | killed after about 2,000 (over 4 GB) | finish, peak 2.5 GB (3.3 GB when a snapshot is also written) |
| Replaying 800 edits after an engine restart | peak 8.2 GB (8 GB limit) | peak 1.0 GB |
| Replaying 3,000 edits | not possible in 4 GB | peak 2.4 GB, **518 s** |

Replay now pauses between edits, because what a collection frees goes only on a later turn of the event loop; autosave
is held off meanwhile. The probe drives `replay` the way `engine/index.ts` does; the worker's own loop is covered only
by the window recovery tests, and memory has not been measured inside the packaged app.

Still open: replay time (8.6 minutes for 3,000 edits) needs recovery from a saved base plus the later edits; and
edit time grows with the history, from about 75 ms at the start to 390 ms at edit 3,000 (cause not yet investigated).
The 3,000 operations were moves only, not yet a mix, and without kill-and-recover in the window.

The Stack drag window test was flaky before this change (2 of 12 without it, under load): it read the drag handles
while a preview redraw had taken them down. It now waits for them to hold still (30/30). Local gate: typecheck,
62 unit tests, 133/133 packaged window tests with `--fail-on-flaky-tests`. No Rust changed.

Fourth dry run (46347826919, commit `629aaaa`): **every job passed**: audit; engine checks, unit tests and packaging
on Linux, Windows and both Macs; packaged window tests (Linux job; Windows; macOS arm64; Intel macOS without the
`@viewport` tests, which its VM cannot draw); installer upgrade drills from 0.4.4 and 0.5.1 on Windows and macOS;
Linux packages; signing. The draft-release step was skipped: no release or tag was made, and the signed trial files
are only workflow artifacts. Nothing was checked on real Mac or Windows hardware, and no ARM64 Windows or Linux
package is built.

### Phase 3, recovery from a base, 2026-11-29

After an engine restart, replay now starts from a **base**: the newest autosave that held the newest point, kept as a
hard link beside it, with the session's ID, a hash of its source and edits, and the undo depths below it. It is used
only when all of these match and its undo depth agrees; otherwise every edit is replayed, as before. It is removed
as soon as a new edit replaces a step it covers, and when another model is opened. Undo still takes one press per
step, below the base too. It does not change what "Recover" offers after the whole app closes.

Two related changes: requests now run one at a time (since replay learned to pause, a request could have run against
a half-restored model; never observed), and autosave skips a model that has not changed (it rewrote the whole file
every 90 s).

Same probe and 4 GB limit, 3,000 moves on the Atlas Box copy, base written at edit 2,950:

| | full replay | from the base |
|---|---|---|
| Restore after an engine restart | 518 s | about 15 s (42.9 s less the 28.1 s of undos timed with it) |
| Peak memory of that process | 2.4 GB | 3.1 GB (includes the 120 undos) |

**Open, measured here:** writing the base's snapshot (230 MB at 2,950 edits) took **6.8 s**, and an autosave blocks
the engine for that long. Undo after the restart took about **234 ms** a step at that depth, including the probe's
forced collection at every step: over the 150 ms Undo gate, and not yet compared with a live session at the same
depth. Both, and the growth in edit time, need profiling. A replayed repair or keep of a step made in the same
session may fail, since such steps get new IDs (not yet reproduced; edits of such steps are handled).

Tests: `history.spec.ts` restarts from a base through random edits, undos, redos and saved files, walking every
point afterwards, and refuses mismatched and damaged bases; each of four safeguards removed makes it fail.
`recovery.spec.ts` crashes the real engine and checks that it starts from the base and undoes past it. Local gate:
typecheck, 63 unit tests, 135/135 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check`, originals
unchanged.

Dry run 46354720090 (base recovery): Linux, both Macs and the Linux window job passed. Windows failed one window
test, the new base test, only because the engine process's log does not reach the tests there; its other window
tests passed, the base cases in `history.spec.ts` among them. The test now watches the files; it reads the engine log
only off Windows. 24/24 repeats locally.

Where edit time grows (probe `build/probe/profile.test.ts`, moves on the Atlas Box copy, mean ms per edit over 50):

| | edit 100 | edit 800 | edit 1,500 |
|---|---|---|---|
| The engine's native Move | 48 | 91 | 136 |
| Step list and per-body step information (`model()`) | 7 | 14 | 22 |
| Other measured parts | under 1 | under 1 | under 1 |

So most of the growth is inside the Rust engine's Move, in proportion to the number of steps. Not yet fixed.

Dry run 46357130070: **every job passed** on the base-recovery code (audit; engine checks, unit tests and packaging
on Linux, Windows and both Macs; packaged window tests; installer upgrade drills on Windows and macOS; Linux packages;
signing). The draft-release step was skipped; nothing was released or tagged.

### Phase 3, Move on long histories, 2026-11-30

Timers inside a Move at edit 1,500 (135 ms): working out every step's fingerprint again 54 ms, building the undo
patch 42, copying the model 13, choosing the step's name 12, copying the document before the change 7, edit checks 6,
and moving the geometry 1. Three of these are fixed: an unchanged step's fingerprint is reused after comparing
everything it is hashed from; the undo patch is built without copying the step list; and so is the name.

Engine probe, moves on the Atlas Box copy under a 4 GB limit, mean ms per edit over 50, old and new engines run one
after the other:

| | edit 100 | edit 800 | edit 1,500 | edit 3,000 |
|---|---|---|---|---|
| Native Move, before → after | 47 → 15 | 88 → 32 | 132 → 51 | 228 → 92 |
| With the step list (`model()`) | 55 → 23 | 103 → 46 | 155 → 73 | 268 → 130 |
| Peak memory of the probe, MB | 607 → 596 | 1026 → 1009 | 1420 → 1396 | 2418 → 2378 |

These are engine times, not measured in the app window. **Still growing with history:** copying the model and the
document before each step, comparing the steps for the patch, and sending the whole step list after each edit. Removing
that growth needs shared (not copied) step data and a step list sent as changes.

A release addon skips the engine's `debug_assert` checks, and the old-project check reads only saved files, so
`tests/long_history.rs` checks the shortcuts themselves: through 240 moves, rotations, undos and redos, every
fingerprint equals one worked out with nothing remembered and every saved patch equals `make_patch` of the two
documents. It also changes steps and a parameter without changing step IDs; removing any of the three comparisons
makes it fail. Local gate: `cargo fmt` and `clippy`, 112 engine tests, typecheck, 63 unit tests, 135/135 packaged
window tests with `--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Phase 3, replayed step IDs, 2026-11-30

A replayed step gets a new ID from the engine, and a later edit that named the old one failed. Reproduced with Keep:
a fillet made in the session, its cylinder then edited so the fillet could not be built, and the fillet kept; after an
engine restart recovery stopped with "This history step is no longer available." Only setting edits had a workaround.
Each edit now records the IDs of the steps it made, and replay renames them in every later edit, text included; the
workaround is gone. Drawing a sketch and extruding it already worked, since the window chooses a sketch's ID.

`history.spec.ts` replays the Keep case twice over, and from a base taken before and after the restart; the Keep test
failed on the old code. Repair uses the same renaming but has no case of its own: no way was found for a step made in
one session to need it. Local gate: 112 engine tests, typecheck, 63 unit tests, 137/137 packaged window tests with
`--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Phase 3, autosave and the size of the history, 2026-11-30

At 2,950 moves on the Atlas Box copy the saved `model.json` was 335 MB, and compressing it took 5.3 s of a 6.8 s
save, with other requests waiting. Every undo patch that added a step named the whole list of step IDs in order, so
the history grew with the square of its length (in the original project too: 4.3 MB of its 9.3 MB history). A patch
now names an order only when removing and adding its entries would not give it, in either direction. SimpleCAD 0.4 and
the 0.6.0 engine read a missing order that way (read in their code; a new file was not opened in them). Saved patches
in older files are left as they are.

Engine probes, same project and 4 GB limit (`build/probe`, engine only, not the app window):

| At about 3,000 moves | before | after |
|---|---|---|
| Base or autosave snapshot, 2,950 edits | 6.8 s, 230 MB | 0.52–0.6 s, 114 MB |
| Restore from that base after an engine restart | about 15 s | 6.0 s |
| Full replay | 518 s | 178 s |
| Peak memory, 3,000 live edits (with the snapshot) | 2.5 GB (3.3 GB) | 1.83 GB with the snapshot |

The snapshot meets the 1 s target set for it, so it stays on the engine's thread.

**Still open, Undo:** 120 undos at 3,000 edits, each timed alone, with cleanup run as the app runs it and outside the
time: p50 240 ms live (p95 280, max 794), 214 ms after a restart from the base, 241 ms after a full replay. The target
is 150 ms. The newest 25 points are kept ready; these timings are mostly the points beyond them.

`a_patch_keeps_an_order_only_where_the_changes_alone_would_lose_it` covers additions, removals from the end and the
middle, and reorders, each forward, back and forward again; `tests/long_history.rs` compares the whole document at
every undo and redo. The two comparisons with files the Python app saved now ignore patch orders. Local gate:
`cargo fmt` and `clippy`, 113 engine tests, typecheck, 63 unit tests, 137/137 packaged window tests with
`--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Phase 3, Undo on long histories, 2026-11-30

An Undo past the 25 points kept ready spent 31 of about 145 ms (1,500 edits) applying its patch, nearly all of it
putting every step back into its standard form. A step identical to one already in that form is now left as it is;
debug builds also work each of those out in full and compare, so every engine test checks the shortcut.

| 60–120 undos past the kept points, median | before | after |
|---|---|---|
| 1,500 edits | 145 ms | 125 ms |
| 3,000 edits, live | 240 ms | 203 ms (p95 233, max 777) |

**Open:** the 150 ms target is **not met at 3,000 edits**, and nothing has been timed in the app window or on native
Wayland. What is left walks or copies the whole step list several times per Undo (at 1,500 edits: copying the model
18 ms, rebuild setup 14, assembling the result 14, working out what the patch touches 11, the step list for the window
26). Removing it needs steps shared between points rather than copied, and a step list sent as changes.

Local gate: 113 engine tests, typecheck, 63 unit tests, 137/137 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check`, originals unchanged.

### Phase 3, long mixed session and resource warnings, 2026-11-30

**Engine, mixed operations** (`build/probe/mixed.test.ts`, Atlas Box copy, 4 GB limit): 3,000 operations (create,
move, rotate, push/pull, hole, fillet, setting edit, delete, undo, redo) ran in 111 s; the live session peaked about
1.2 GB. Restored from a base kept at edit 1,658 of 1,716 in 3.3 s, and by full replay in 63 s (peak 2.1 GB over both);
both showed the same bodies, bounds (to 0.01 mm) and volume (to 1 mm³) as the live session. The only refusals were
fillet attempts on edges that cannot take one, while the probe looked for one that can.

**Packaged app** (`build/probe/window-memory.spec.ts` under Xvfb, memory read from outside with nothing forced):
600 keyboard moves on the Atlas Box copy. Engine process 472 MB opened, 709 MB after 600 moves (peak 919 MB); all
app processes 1.55 → 1.83 GB. A move took 787–933 ms from key press to History, including the app's 250 ms wait after
the key is released. The engine was then killed: recovery showed all 1,158 History entries in 8.1 s, and 40 undos
followed (engine 890 MB). Only moves were driven in the window; the mixed operations ran against the engine alone, and
3,000 operations have not been run in the window.

**Warnings.** A failed autosave was silent. It is now reported with **Save now**, until a copy is written or the work
is saved. When the system has under 400 MB free (not judged on macOS) or the engine holds half the memory, the app
says so and offers **Save now** and **Restart engine**, which keeps a base and restores the session in a new engine.
History is never trimmed. `recovery.spec.ts` covers both (a failing write is made by blocking the copy's file, low
memory by lowering the limit); both tests failed before. A full disk and real memory exhaustion were not produced.
Local gate: 113 engine tests, typecheck, 63 unit tests, 139/139 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check`, originals unchanged.

Release dry runs on the history work. Run 46455252624 (`e704a4b`): every job passed except Intel macOS, where one
test passed only on retry (the matching-thread preview took 4.9 s of the 5 s allowed; that one check now allows 30 s).
Run 46461901710 (`621a485`): **every job passed**, with the window tests (Intel macOS without `@viewport`), the Windows
and macOS upgrade drills, Linux packages and signing. No tag or release was made.

### Phase 3, empty new project, 2026-11-30

A new project has no parts and no history, shows the grid, axes and a line of guidance, and frames the view for a part
of a few centimetres. Saved projects are not changed. `empty.spec.ts`: the empty project saves and reopens; a first
shape is added, undone and redone; deleting the last part leaves an empty project that saves and reopens; the engine
is crashed and comes back empty with no recovery file left; STEP, STL, OBJ and 3MF export are disabled; each command
that search offers in an empty project (all but the update check) runs without an error or a crash. Not covered:
"Recover" after the whole app closes with unsaved work that has no parts.

Most window tests were written on the old starting box. They ask for it with `SIMPLECAD_STARTER_BOX=1`, which gives
the same project as before, so what they check is unchanged; users never get it. Local gate: 113 engine tests,
typecheck, 63 unit tests, 141/141 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check`, originals
unchanged; the every-command test was added after that run and passed on the same build.

### Phase 2, editing a Matching Thread from History, 2026-11-30

**Edit Matching Thread** did nothing but disable its own button: the engine offers the step's fit settings, but the
window had no panel for it. Every other editable step type opens one (checked against the engine's two lists of
editable fields). It now opens the settings panel, with the thread's own clearance choices and checkboxes. The tube
case in `matching-part.spec.ts` edits the clearance, undoes it, and failed before the fix.

### Phase 2, App.tsx split: code moved, 2026-11-30

Moved out of `App.tsx` with no change of logic (2,183 → 1,769 lines): face and pick names and readings
(`describe.ts`), the theme (`preferences.ts`), Stack & Place's settings, panel, guides and drag (`StackTool.tsx`),
arrow-key nudge (`useNudge.ts`), the other keys (`useShortcuts.ts`) and the file actions (`useProjectFiles.ts`). The
key handlers still subscribe again on every render, as before. Local gate: 113 engine tests, typecheck, 63 unit tests,
142/142 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Phase 2, App.tsx split: one open tool, 2026-11-30

About twenty flags became one `ActiveTool` (`activeTool.ts`). The lists that repeated them disagreed, so two panels
could stack in the view. Reproduced on the old build, one case at a time: Draft then Shape; a saved Move's settings
then Hole; Clip Joint then History's Edit; and Stack & Place, which is offered over a Clip Joint with a face picked.
Opening a tool now closes the open one (`tools.spec.ts`).

Where the lists differed on purpose or by habit, each keeps its behaviour under a named rule:

- Choosing nothing (an empty click, or a tool that clears the choice as it opens) leaves Hinge, Clip Joint, Draft and
  Threaded connection open.
- A restarted engine also leaves the sketch solid tool, Matching Part and step settings open.
- With Draft or step settings open, the rest of the window behaves as with no tool: parts can be chosen, dragged and
  nudged, and Escape does not close them. (They could also be deleted until deletion was rebuilt, below.)
- A typed pull waits only for Stack, Shape, a face tool, Move/Rotate or Measure; Stack & Place is offered over every
  tool except Shape, a face tool, Move/Rotate and Measure.

**Decided since:** Delete is off while any tool is open, and Escape closes any tool, Draft, step settings and Repair
included (below). **Still open:** whether a restarted engine should close the tools whose picks it keeps. Local gate: 113 engine tests, typecheck, 63 unit tests, 143/143 packaged window tests with
`--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Phase 2, App.tsx split: face tools and Repair, 2026-11-30

The eight face-tool panels (`FaceToolPanels.tsx`) and the Repair form (`RepairForm.tsx`) moved out with no change of
logic; `App.tsx` is 1,711 lines. The other tool panels each read dozens of the window's values; moving them as one
block would only move that list, so each moves when the panel shell and the Stack, Align and Connect rebuild give it
its own module. Local gate: 113 engine tests, typecheck, 63 unit tests, 143/143 packaged window tests with
`--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Phase 3, grouped steps, 2026-11-30

Moving several parts, and adding the thread calibration gauges, record one engine step per part. A session undid them
with one press, but after saving and reopening each part took its own press (reproduced for the move). The engine now
merges what one action records into a single Undo, as imports already did (`Model::group_since`); replay after a
restart merges them the same way. `history.spec.ts` checks both actions, one Undo and one Redo after reopening, and one
Undo after a restart. Files saved before keep their separate entries. Multi-paste, multi-hole, multi-face and
multi-colour actions will use the same grouping when they are built. Local gate: 113 engine tests, typecheck, 63 unit
tests, 144/144 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check`, originals unchanged.

### Closing just after a save or an edit, 2026-11-30

Release dry run 46488982793 (`d71c7de`): every job passed except Apple Silicon macOS, where one window test passed only
on retry. Its first attempt saved, saw the title show the saved name, then `app.close()` never finished (its trace);
nothing quit. The "unsaved changes" guard was added and removed by an ordinary React effect, which runs after the
screen changes, so a close right after saving was still held back to ask. A new test in `saves.spec.ts` watches the
title and tries to close the moment it changes: on the old code, a close as soon as the title showed saved was still
held back; with the guard updated as the screen is, five edits and saves in a row behave (and so does the other
direction, where an edit's mark appears; that one was not seen to fail). The same run's Apple Silicon VM was slower
throughout: window tests 1.64× the earlier run's median time, but also the Rust compile and tests (+17–22%),
`npm run dist` (+50%) and the engine library's load (+55%), while Windows was unchanged. Local gate: 113 engine tests,
typecheck, 63 unit tests, 145/145 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check`, originals
unchanged.

Release dry run 46499460383 (`1bdb323`): at first every job passed but Windows, whose window tests passed and whose
installer upgrade drill then hung until GitHub reported "The hosted runner lost communication with the server"; the
drill runs only `--version` and `--self-test`, which open no window, and took 191 s on the two earlier runs. Rerunning
the failed jobs: **every job passed**, the Windows installer drill among them. No tag or release was made.

### Phase 3, deletion, 2026-11-30

**Reproduced first.** Deleting a part that another step reads left it on screen with that step asking for repair:
`delete_bodies` on `grid.scad3` still showed A (`delete_dependents.rs` failed on the old code), and in the packaged
0.7.0 build a cylinder used by an Arrange step stayed in the parts list (`delete.spec.ts` failed). The cause is the
rebuild's fallback to the last good model: a failed step brought back every part it had written. "Keep as it is" also
refused any round part with fewer than three corners (a stacked cylinder), because it compared corner points only.

**Now** (`Model::delete`, `scad/src/document/delete.rs`): when other steps use what goes, the window asks first and
lists what each choice does: delete those steps too, keep what they built (as a `kept` step holding the shapes, or as a
Move for a stacked part), or cancel. Nothing is left failing, so nothing can bring the part back. A History step can be
deleted the same way; later steps move onto the step before it where they can. All of it is one Undo, and a delete that
fails changes nothing. "Keep this shape" now also works for a step that makes several parts, so projects the old delete
broke can be repaired. Delete is off while any tool, History edit, repair or sketch is open. Edits recorded before this
(no choice in them) still replay as SimpleCAD 0.4 deleted. `delete.rs` and the saved rebuild are unchanged.

**Real projects.** A probe (`build/probe/delete_real.rs`, not part of the suite) deleted up to 20 parts from copies of
the 15 projects in the compatibility list, with each choice offered: every delete left the part gone with no new failed
step, saved, and undid to the same steps; on the projects under 200 steps, rebuilding every step from scratch after
each delete showed no new failure either. (Spondge Holder already has 79 of its 135 steps fail that way before any
delete; it shows its saved results.) Keeping shapes is still refused for 3 parts, where a part to be kept is not on
screen. Running it found four faults, each fixed:

- Keep was wrongly refused on Atlas Box ("Box5 A"): the kept part had the same faces listed in another order. Faces
  now match in any order (a unit test in `delete.rs` failed first).
- Keep was refused with an engine message when a step was broken already, or followed one that was: it now keeps what
  is on screen (two tests failed first).
- A rebuild keeps the old "failed" note of any step it does not run, so a step cut off by an earlier choice could be
  kept or removed again and again (Spondge Holder ended in "could not be sorted out"). Notes of steps about to rebuild
  are now cleared. Only the real-project run reproduces this one; no small case was found.
- A step that shows its old result but fails when rebuilt could be removed without asking after deleting half of a
  split. The window now checks whenever a delete makes any step run again (a test failed first).

**Cost, on those copies.** With nothing to rebuild, delete costs what it did. With dependents, both choices are carried
out before the question appears, and taking one reuses its result. Time until the question (release engine), with the
old delete, which left steps broken, in brackets: Atlas Box copies about 8 s (0.1–0.7 s), Spondge Holder 4.7 s
(1.8 s), Addi Keychain 24 s (1.2 s); most is rebuilding the steps after the removed ones. Before reusing the result
and skipping unchanged parts these were 17 s, 7 s and 31 s. In the packaged window on an Atlas Box copy, the question
for its Box took 9.6 s, for three other parts 1.2–2.2 s. The window waits meanwhile, with no way to cancel until the
question is up. Since then the question appears first and each choice is worked out after it (UX overhaul, phase 8).

**Memory** (`build/probe/delete-memory.spec.ts`, packaged, Atlas Box copy): engine 472 MB open, 589 MB with the first
question up and just after Cancel, at most 642 MB over four cancelled questions, 469 MB once memory was collected.

**Test-only note.** The History-step window test starts from an empty project: the test suite's starter box gets a new
id each time the engine starts, so a replayed delete of that one step could not find it. New projects in the app are
empty, so no user step has that problem.


Local gate, with the four fixes: 134 engine tests, typecheck, 63 unit tests, 151/151 packaged window tests with
`--fail-on-flaky-tests`, `oracle.mjs check` on all 15 projects, originals unchanged. The question and History were
checked in screenshots at 800×600 to 1600×1000, light and dark. Not yet run on GitHub: the next dry run is at the end
of group A.

### Phase 3, view modes, 2026-11-30

Each part, several at once or the whole project can be drawn solid, solid with edges (as before), X-ray or wireframe,
from the toolbar (project) and a part's right-click menu. (The project control was first in the view's bottom left
corner, where it covered two tests' clicks on empty space; the corner now shows only the X-ray slider, while something
is X-ray, and a joint tool's switch.) X-ray and wireframe edges are mid-blue, which reads on the light and the dark
background. The project mode lies over
the parts' own and gives them back when turned off; X-ray's see-through has a slider. A click goes through see-through
parts to a solid one behind. While Clip Joint, Hinge or Threaded Connection is open, the parts it joins are X-ray (or,
by its switch, wireframe or solid) and every way of closing it gives their views back, because the view is worked out
from the open tool rather than stored. The footer's "Hide edges" became the project's Solid. Escape now closes any tool,
Draft, a History step's settings and Repair too (`tools.spec.ts` failed first).

View settings are not part of the project: `display.spec.ts` checks that changing them leaves no unsaved mark, no
History step and a byte-identical saved file. They last while the project is open. **Hiding a part is the same: Save
does not record it,** as in 0.6.0; a file that already has hidden parts opens with them hidden. (The plan said hiding was
saved; it is not.)

**Cost** (`build/probe/view-perf.spec.ts`, packaged, a UPS Atlas copy, 59,000 triangles): 4–6 draw calls a frame in any
mode, whatever the face count; building the per-mode meshes after a change takes 10–19 ms. Dragging now draws only the
dragged parts; the rest stay as they are drawn. Screenshots from 800×600 to 1600×1000, light and dark.
Local gate: 134 engine tests, typecheck, 70 unit tests, 157/157 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` on all 15 projects, originals unchanged.

### Phase 3, snapping, 2026-11-30

**Reproduced first:** on a 100-sided prism Measure offered only "edge" and "surface" (`snapping.spec.ts` failed): points
were worked out from the on-screen mesh, only for parts under 80 faces or 240 edges. A curved edge's "midpoint" was
also read from the mesh, so it lay off the real curve.

**Now** every point comes from the exact geometry (`occt::snap_data`, plus each flat face's centre): corners, edge
midpoints (none on a full ring), circle, arc, ellipse and sphere centres, cylinder axes, straight edges (for
crossings), and the part's centre of mass. With these the window picks, by screen distance and priority: the origin,
construction points and the points of construction planes and axes, crossings of two parts' straight edges that meet in
space (curved crossings are not found), the nearest point of an axis, and on empty space the 5 mm grid. A point picked
on a face or edge is moved onto the exact surface or curve by the engine. The marker carries its name and lights its
face or edge. Settings switches each kind off and sets the snap distance (default 22 px; older settings still load).
Holding Shift in Measure takes the plain point. Move magnets use the same points and switches, and keep 0.2.0's 10 px
catch.

**Cost** (`build/probe/snap-perf.spec.ts`, packaged, a UPS Atlas copy): each part's points are fetched when first
needed, once per shape. The 2,944-face part's 21,900 points take about 1 s the first time; hovering costs a median
7.7 ms (90th percentile 13 ms). Removing duplicate points pair by pair had blocked the window for seconds on that part
(the unit test measures 13 s for 40,000 on the old check).

Local gate: 142 engine tests, typecheck, 76 unit tests, 160/160 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` on all 15 projects, originals unchanged. Screenshots at 800×600, dark; the Measure panel and Settings
still scroll awkwardly there (item 4).

### Phase 3, panels, 2026-11-30

**Reproduced first** (`panels.spec.ts` failed): Measure and Stack & Place scrolled inside the scrolling panel — they are
`section`s, and the panel's override removed height limits from `form`s only, so their 45% and 50% caps stayed (the
reported Stack menu). Apply, Cancel or Close were out of reach without scrolling for Fit & Clearance, Hole, Shell,
Text, Face Texture, Offset Plane, Vent and Stack & Place.

**Now** the panel is the only scroll area, its inner forms size to what they hold, and each tool's button row stays at
its bottom while it scrolls. A pinned row cannot leave a grid cell, so forms that hold one lay out as a column, which
looks the same. The panel is 18 rem, narrower only when the view is. Settings keeps Apply and Cancel in the dialog's
footer. The other dialogs already had pinned buttons (Delete) or are lists (command search). Screenshots at 800×600 and
3840×2160.

Local gate: 142 engine tests, typecheck, 76 unit tests, 165/165 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` on all 15 projects, originals unchanged.

### Phase 3, threads on shelled cylinders, 2026-11-30

**Reproduced first**, with the 0.6.0 thread code. Which of these was reported isn't known:
- **Inner face refused:** "Closest standard size" took the nearest size even when this printer can't print it. On the
  inside of a shelled cylinder that was common: ⌀15 with the default 2 mm wall picked 7/16-14 (0.57 mm tooth,
  refused) although P10 fits; ⌀25 with a 1 mm wall picked G5/8.
- **Outer face "worked" on a thin wall:** P30 on a 1.5 mm wall cut through it and left a spring; some 0.6–1 mm walls
  left 2 solids. Reported as success in the window.
- **Outer face refused with the wrong advice:** some thin walls said "Try a coarser size", which cuts deeper.
- **Resize to fit** a bigger size filled the hollow.

**Now**, for steps made by 0.7.0 (marked `wall_check`):
- The printer's 0.8 mm minimum wall must be left behind the deepest cut. This is checked on a shaft, and on a hole
  made bigger to suit; an unchanged hole is only added to. The refusal gives the wall thickness needed, names what to
  change, and names a size that fits if there is one. The preview shows it, and Apply adds no step.
- "Closest standard size" is the closest one that can be made on that face: printable, deep enough to bite, and
  leaving the wall. History says when it isn't the closest. That note goes at the step's next rebuild, since the size
  is then saved on it.
- Resize builds a shaft up with a ring, so a hollow stays. A thread that would split the part is refused.
- Matching Thread and Threaded Connection use the same check. Editing the Shell later checks the thread again, and
  the thread step then fails with the same message.
- Saved steps without the mark rebuild as before (`only_marked_steps_are_checked_when_they_rebuild`).

**Settings against §10.** Standard, nominal diameter and pitch: Thread size, grouped by standard (each size fixes
all three), plus Resize to fit. **Thread depth: new.** It's blank for the size's own, and a matching bolt or nut
takes it too. Length: Threaded length. Hand: Left-hand thread. Internal or external: from the picked face. Start:
Start at (top or bottom). Clearance and tolerance: the calibrated clearance presets, for internal threads. A custom
pitch or diameter outside the size tables isn't offered.

**Limits.** The wall is measured as the share of a 0.8 mm ring behind the thread that is solid, without the
chamfered ends. Up to 5% may be missing (cross holes, deep chamfers), so a thin spot on one side that small passes.
Threaded holes from the Hole tool only add material and aren't checked. They have Thread depth, but their "Closest
standard size" works as before.

**Cost** (release engine): the same thread rebuilds in 855 ms with the check and 854 ms without (⌀30 solid), and in
894 and 881 ms on a 3 mm shell. Creating takes 930–950 ms. A refusal takes 21 ms.

The first gate run found two failures. Editing a Matching Thread couldn't be applied: its panel had gained a blank
Thread depth. A matching thread takes its depth from its source, so the panel no longer offers it. `display.spec.ts`
read the triangle counts while Box2 still had its move handles from being made; the view modes already read the same.
It now waits for the counts (40/40 on repeat).

Local gate: 154 engine tests, typecheck, 77 unit tests, 167/167 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` on all 15 projects, originals unchanged.

### GitHub release dry runs after group A, 2026-12-01

- **46579196406** (`b68c8e1`): the audit failed on `cross-spawn` GHSA-ghv9-86vm-4v8m, published that day. It's used
  only by `electron-builder`. 7.1.2 was compared file by file with 7.0.6, then taken (`e05373b`). The macOS Intel
  runner couldn't resolve github.com.
- **46579990083** and **46584593284**: `display.spec.ts` failed on macOS arm64 and Windows only. The second run
  included `a1b867e`, which fixed a real race in the add-box helper, but that wasn't the cause; its commit message is
  wrong about this. **Cause:** on their smaller screens, the test's click, 20 px to the side of the inner box's
  anchor, fell on the outer box's top edge, which a click takes before the face (as designed). Reproduced with
  `SIMPLECAD_WINDOW` at 800×600, 1024×600 and 1024×728. The test now clicks the anchor itself and passes at six
  sizes.
- **46591104777** (`5ac2b45`: items 1–6): **passed** on the second attempt. All five builds and the Linux window
  tests passed first time. The Linux packages stage got HTTP 618 downloading `nfpm`; rerunning only that stage
  passed. Nothing was published: the latest release is still 0.6.0, with no 0.7 tags. **This completes group A's
  dry run.**
- **46603345871** (`378d51b`: Stack and Align): the Windows, macOS arm64 and Ubuntu builds and the Linux window
  tests passed, Align's included. macOS Intel failed the snap-point speed check at 718 ms against its 500 ms limit.
  The limit is now 3 s (`f485522`; the slow method it guards against took 13 s on a fast machine). Because of that
  failure, the later Intel checks and the Linux packages didn't run. The next dry run covers them.
- **46614759541** (`214656a`: Connect): Windows, Ubuntu and the Linux window tests passed. The macOS Intel thread
  test and the macOS arm64 Align test failed on slow machines: a 4.8–5.0 s cut against a 5 s limit, and a click
  while a restarted engine was still reloading (reproduced by pausing it). Both tests were fixed in `47005da`.
- **46621158279** (`6de741a`: Peg & hole): every job passed, including both Macs, the Linux window tests and the Linux
  packages. The release-creating step was skipped, as in every dry run. First fully green run since `5ac2b45`.
- **46640106146** (`0550457`: Screws, Hook & slot): the Windows build failed: `clip.cpp` took an array iterator as
  `const auto *`, a pointer only on Linux and macOS. Both Macs, Ubuntu and the Linux window tests passed; the Linux
  packages were skipped. Fixed with the per-joint checks below.
- **46650502745** (`9ad33b7`: per-joint checks): Windows, both Linux jobs and the Intel Mac passed. On the macOS
  arm64 runner all 182 window tests passed, then Apple's `hdiutil` failed to attach the new disk image
  ("Resource temporarily unavailable"), a runner fault. Re-run, that job passed; the Linux packages job after it
  then failed downloading Ubuntu's own packages (a network fault) and wasn't re-run, as the next run covers it.
- **46665701990** (`7a14cd1`: placing joints): both Linux jobs and the Intel Mac passed. On Windows, whose runner
  screen is small, the hand-placement test failed: the joint panel covered the dots it asks you to drag. It
  reproduced at 1024×728 and 800×600, where the test hadn't been run after placing was built (the macOS arm64 job
  was cancelled when Windows failed). Fixed with the clipboard below: the view now moves a joint's dots out from
  under its panel when they appear there or the panel grows over them, never during a drag.
- **46691551734** (`1aca9ae`: clipboard): Windows passed, including joint placing and `clipboard.spec` (confirming the
  panel fix above), as did Ubuntu and the Linux window tests. The Intel Mac, whose runner has no 3D graphics, failed
  only the new redraw test, which lacked the `@viewport` tag that job skips (fixed with the holes). The macOS arm64
  job never got a runner ("capacity constraints").
- **46707146706** (`9d060f1`: flat-face holes): Ubuntu, Windows, the Intel Mac and the Linux window tests passed. The
  Apple silicon job got a runner at last and ran 189 tests green, clipboard, joint placing and hole placing included;
  one right-click menu test failed once and passed on retry, which `--fail-on-flaky-tests` makes a red job. The saved
  trace showed no menu open after the Menu key. Cause (reproduced first, 3 of 3 failing): a menu puts focus back from
  a timer after it has gone, and when the next menu was already open by then, that moved focus out of it and closed
  it. The test opened the second menu 40 ms after choosing an item in the first; a busy machine can be later than that.
  Focus that is on anything real now stays put (`ux.spec.ts`, "a menu that finishes closing late leaves the next menu
  open", plus the original test 5 times over).
- **46726499853** (`29692b7`: holes in round sides, the menu fix): Ubuntu, Windows and the Linux window tests passed
  (195). Each Mac passed all but one test on its first try and the retry: Apple silicon, the Stack & Place test (Command
  search stayed open after choosing a command; not reproduced); Intel, Matching Part's threaded M20 hole (its preview
  and step together passed the test's five seconds). Both are dealt with under item 12 below.
- **46741688085** (`b7517b0`: holes edited, the dry-run fixes of the run above): Ubuntu, Windows, **both Macs including
  Apple silicon** and the Linux window tests all green on the first try, no flaky test. That is the first all-green
  Apple silicon run with the clipboard, joint placing, hole placing and hole editing tests in it, which closes groups B
  and C so far. The Linux packages built and were checksummed and signed; the draft-release step was skipped (nothing
  published, no tag, 0.6.0 still the latest release).
- **46764334414** (`058f7bf`: textures, the shortcut fix): Ubuntu, the Intel Mac and the Linux window tests passed. The
  Apple silicon job again never got a machine ("capacity constraints"). The dependency audit failed on a new
  high-severity advisory in `tar` (GHSA-25mm-r35j-6hgm, in 7.5.22 and 7.5.23, which the packaging tools use); `npm
  audit fix` puts it back to 7.5.21 and moves electron-builder and its packages by a patch release each (26.18.0 to
  26.18.1): no `package.json` change, high findings now none. Windows failed `empty.spec.ts` (every command offered in an
  empty project, which includes Paste): the clipboard there outlives the app, and the new last test of
  `clipboard.spec.ts` left a copied part on it for the next test to paste (Linux's clipboard dies with its app, so the
  local runs missed it). The test fixture now clears the clipboard as each app is closed.
- **46773733292** (`247115f`: colours, with the fixes from the run above): the dependency audit, Ubuntu, Windows, **both
  Macs** and the Linux window tests all green on the first try, no flaky test. The Windows clipboard failure and the
  `tar` advisory of 46764334414 are fixed; the Apple silicon job got a machine this time. The Linux packages stage
  passed too: every job green, nothing published.
- **46816101201** (`20cf36e`: version 0.7.0, the camera diagnostics): **every job green**: the dependency audit (the `tar` 8.0.5
  override), Ubuntu, Windows, both Macs including the Apple silicon Mac, the Linux window tests, and the **Linux
  packages with the upgrade drills from the published 0.6.0 to this 0.7.0** (deb, rpm and AppImage); the release step
  skipped, no release or tag created. The views test that failed on the Apple silicon Mac in the run before passed first
  time here: **the cause stays unconfirmed**, and the test now prints the camera when it fails.
- **46810215054** (`d155844`): the audit, Ubuntu, Windows, the Intel Mac and the Linux window tests passed; the Apple
  silicon Mac failed the standard-views test three times in a row (the camera along Y within a few degrees but not
  exactly, for 15 s), also with the wait for the first framing. Not reproduced on Linux at 3 sizes, repeated, or with a
  device scale factor of 2.
- **46803596451** (`9ee1b68`: measure, and the controls tests made platform-aware): Ubuntu, Windows, the Intel Mac and the
  Linux window tests passed, and the two controls tests that failed on the Apple silicon Mac now pass there. Two
  other things failed. **The dependency audit**: eleven node-tar advisories published that week cover every 7.x, which
  `electron-builder` and `node-gyp` still ask for; an override to `tar` 8.0.5 (packaging tools only) clears them (`6054b2a`).
  **One flaky test on the Apple silicon Mac**: `views.spec.ts` "the standard views look from each side" failed once
  and passed on retry (`--fail-on-flaky-tests` fails the job on that): after Front view the camera was along Y within
  about 8° but not exactly, for 5 s. The cause is **not confirmed**: the guess is that the first framing of the model
  was still moving the camera (the test read its distance from before it). The test now waits until the camera has
  settled, and gives each pose 15 s; it passed 12 of 12 repeated locally.
- **46796372725** (`2f8711d`: controls): every job green but the Apple silicon Mac, where two `controls.spec.ts` tests
  failed: they pressed Control and read "Ctrl+Z" and "Alt+Left button", where a Mac's main modifier is Command and
  it shows ⌘Z and ⌥. The app was right, the tests were Linux-shaped; fixed in `9ee1b68`. Linux, Windows, Intel Mac and the
  Linux window tests passed; the Linux packages stage did not run after the failure.
- **46780340840** (`6bd2f87`: names and views): every job green on the first try (audit, Ubuntu, Windows, both Macs, the
  Linux window tests, the Linux packages); the release step skipped as always, no release or tag created.

### Phase 4, Stack, 2026-12-01

**Before:** Stack needed the face to set down to be clicked first, and the target chosen from a dropdown. It moved one
part only.

**Now:** choose the parts (the Bodies list or the view; Ctrl-click for more), Stack & Place, then click the face to
stack onto. Choosing a part instead takes its top, and Top, Left, Front, Bottom, Right and Back choose another side.
The keyboard face list does the same. With every part chosen, the others go onto the last one chosen.
- **The face set down** is chosen for you: of the faces already facing the target, the lowest one, so the part
  doesn't turn and nothing goes into the target. With none facing it, the first part's largest flat face turns to
  meet it. Concentric takes the round shaft or hole that fits best. A click on a moving part, or choosing one of its
  faces in the list, sets that face down instead, and Choose for me undoes that. A part with no flat face says to use
  Concentric.
- **Several parts** move as one rigid group in one History step, centred together. If a part reaches below the face
  set down, the group is lifted so that nothing goes into the target. They follow the target when it rebuilds. I read
  §5's "grouped objects" as: every part chosen moves as one group.
- **Settings** (Placement, Horizontal and Vertical with their gaps, Offset, Rotation, Flip) are under More…. The
  face guides and drag stay. 0.2.0's anchor grids aren't offered: side or centre placement with gaps covers them.
- **Saved steps:** a one-part stack saves the same `align` step type as before, now named Stack. Several parts add
  `also` to it, which older steps don't have.

Tests: `stack.rs` (10: face choice for the top, side, underside and a cylinder; the lowest face of a group; a sphere
refused; a group rigid, centred, above the target, undone at once, following a taller target and kept when the
target is deleted; a turned group). The turned-group test fails without the lift: a part ended 16 mm inside the
target. `stack.spec.ts` covers no dropdown, the view, list and keyboard picks, overriding the contact face by
clicking the moving part, two parts at once and Undo/Redo. Screenshots at 1440×900 light and 800×600 dark.
Deleting either part of a stacked group asks first, and nothing is left broken. Keep leaves the other part where it
is. Deleting the Stack step with it returns the other part to where it was, and the dialog says it changes. A saved
group stack reopens, rebuilds from scratch to the same places, and its Offset moves both parts. The turned-largest-face
fallback and the concentric face choice are tested too. Offset in `engine.spec.ts` is now under More….

Local gate: 164 engine tests, typecheck, 77 unit tests, 170/170 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Phase 4, Align, 2026-12-01

**New tool** (0.2.0's Align had no preview). Choose two or more parts, then Align, from the bar or search. Pointing at a
button, or tabbing to it, previews it: the status says which parts move and which stay, and the parts to be moved
show where they were. A click applies it as ordinary Move steps under one Undo; the panel stays open. If nothing
would move, it says Already lined up and adds no step. A group chosen whole moves as one item. Parts picked with a
box have no order, so only All is offered.

**§5 against the controls.** Left, centre, right: X row. Front, centre, back: Y row. Top, middle, bottom: Z row
(Top, Centre, Bottom). Alignment along X, Y and Z: the three rows. Centre to centre: the Centre buttons, or Centres
on all three. Equal spacing: Space out, for 3 or more parts, or 2 or more with a set gap. A fixed reference: First
chosen or Last chosen. The whole selection: All. Face to face: Stack & Place, linked from the panel. **Edge to
edge: partly.** The side buttons line up the parts' outer sides. Joining two edges you pick (a slanted one, say)
isn't built. 0.2.0 had a function for it that nothing in its window called.

**Measuring.** Offsets come from each part's exact geometry. The usual measurement reads the display mesh once a
part is drawn: on a turned ⌀14 cylinder it was 0.047 mm off (`line_up.rs`). Parts that are only triangles (large
mesh imports) gave all zeros from the exact measure, which would also have put them inside the target in a group
stack. They're now measured by their triangles (`line_up.rs`, `stack.rs`; both failed first).

**Naming.** New Stack steps are now called Stack in History. Align is its own tool, and saved projects keep their
Align names.

**Why measuring needs no marker.** Stack measures parts through the same function as Align. For a part with
surfaces it calls the old exact measure, so the result is identical. Only a part made of triangles measures
differently. Such a part can't have been moved by a 0.6.0 Stack, which refuses a face that isn't flat, and a
target is never measured this way. The lift above the target runs only for several parts (`also`), which only new
steps have. The Python-parity placement test (`align.rs`) and the old-project check cover saved placements.

**Cost** (a UPS Atlas copy, packaged): previewing on its 2,944-face part took 0.6–1.2 s, of which the exact
measurement is 68 ms.

Tests: `lineUp.test.ts` ports 0.2.0's six alignment cases. `align.spec.ts` covers preview, apply, one Undo and
Redo, Already lined up, the first chosen staying, even and set gaps, a group, and replay after an engine restart.
It checks each Move's distance in History exactly (-60, not -59.9999999). Select all gives no First or Last chosen. Run at the default size, 800×600 and
1024×600; screenshots in both themes; `panels.spec.ts` covers the panel.

Local gate: 167 engine tests, typecheck, 85 unit tests, 175/175 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged. The bar keeps Arrange first for three or more parts, with Align
next.

### Phase 4, Connect (first part: the existing joints), 2026-12-01

**Now:** choose two parts, or click a face on each, or have only two shown; then Connect. A gallery lists each joint
with a drawing and a line on it: Snap tab (a cantilever snap), Retaining clip (a snap with a firm hold and a 60°
catch), Tab & slot (it also interlocks, so there's no separate Interlocking entry), Printed connector; Dovetail,
T-rail and Tongue & groove; Pin joint, Print-in-place, Snap-on and Living hinges; Threaded.
- **Faces found:** for clips and rails, the largest flat faces that touch, face to face; for Threaded, a shaft in a
  hole on one axis. The finder uses the same overlap code and limits as joining. Only touching parts: joining seats
  the first part by centring it, so what parts apart would share isn't known first. Otherwise it says why, and the
  faces are clicked as before. Hinges are still placed by clicking an edge.
- Faces that meet, whether found or clicked before Connect, leave the parts where they are (`describe.test.ts`);
  otherwise the first part is seated on the second, as before. Both parts show X-ray in two colours (Wire and Solid switch there too), and
  Cancel restores the view. All joint types goes back to the gallery.
- Each choice opens the existing tool with its settings, so saved steps are unchanged. The old Clip Joint, Hinge and
  Threaded Connection commands still open from search; the bar offers Connect.
- Clipping two clicked faces takes 5 actions rather than 4 (`clicks.spec.ts`), as Connect asks which joint (§6.1).

Screenshots at 800×600 and 1600×1000 light, and 800×600 dark. `connect.rs` also checks that the retaining clip's
60° ramp reaches the saved step and changes the tab.

Still to do: clearance measured for each type, peg and hole (press fit), screw, hook and slot, handles and several
connectors, per-connector checks, assembled/separated previews, and editing connector positions.

Local gate: 172 engine tests, typecheck, 86 unit tests, 179/179 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Phase 4, Connect: Peg & hole, 2026-12-01

A new clip style, `peg`: round pegs on the first part, with chamfered tips, and holes with a lead-in in the second.
It's laid out, checked against the walls and edited like the other clips. Sizes are 3 × 4, 5 × 6 and 8 × 9 mm,
estimates for a 0.4 mm nozzle. The gallery offers Peg & hole (snug) and Press-fit peg. The calibrated fit sets the
hole against the peg (press is −0.05 mm, a slightly smaller hole). A peg step saves no retention or material, so
History doesn't offer them. Sliding and peg choices start at their fit's shipped clearance, so a quick Apply can't
use snug's value before your calibration is read.

Tests (`connect.rs`): the clips that already existed build as recorded before the change (volume and face count,
three sizes each). A snug peg assembles with no overlap and starts to bind only when shifted past half its
clearance. A press fit overlaps by the expected ring, within 20%. `connect.spec.ts`: both gallery choices, Apply and
History editing.
Screenshots of the gallery at 800×600 in both themes.

Local gate: 174 engine tests, typecheck, 86 unit tests, 180/180 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Phase 4, Connect: Screws, 2026-12-01

A new clip style, `screw`: through the first part, a clearance hole and (if you like) a recess for the head on its far
side; into the second, a self-tapping pilot hole. Sizes M2 to M4 for socket head screws (clearance, pilot and recess
are estimates for a 0.4 mm nozzle, and the panel says so). The thickness under each screw is measured on the part
itself. A length of 0 takes one screw length for the whole joint: the shortest standard one that goes 1.5 diameters into
the second part even where the first part is thickest. Every pilot is drilled for that screw. History names
the screws to buy ("Joined with 1 M3 × 25 screw."). A screw too short, a first part too thin for its recess, or a
hole too near an edge is refused with the numbers. Screw steps save no snap or fit settings, and their screw settings are editable from History.
"Joint removable by screws" covers §6.3's removable fastener; threaded fasteners are Threaded and Matching Part.

Tests (`connect.rs`): the volume cut from each part matches the cylinders to within 0.5 mm³, with and without the
recess; the automatic length; both refusals. On a first part 30 mm thick under one screw and 12 mm under the other,
one length is named and both pilots fit it (this failed first: each screw took its own length and History named
only the longest, so a pilot was too shallow for the screw to buy). `protocol.test.ts`: screw settings are taken only on a screw joint.
`connect.spec.ts`: apply, the History note, editing, with screenshots in both themes.

Local gate: 176 engine tests, typecheck, 87 unit tests, 181/181 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Phase 4, Connect: Hook & slot, 2026-12-01

A new clip style, `hook`: an L-shaped hook on one part, a slot with a ledge in the other. All hooks face the same
way, so they slide home together. The way is turned in quarter turns on the joined face (`turn`, saved only on hook
steps and editable from History); History says which way that is in the model and how far: "To fit them, set Box2 on
Box 1.6 mm toward -Z, then slide it toward +Z." Sizes are estimates for a 0.4 mm nozzle. Limits: only friction
stops the hooks sliding back (no catch), and a fit under 0.05 mm is refused, since hooks must slide.

Tests (`connect.rs`): for every size, with the hooks on either part, the assembly path History describes is checked
at 9 points dropping on and 9 sliding home, with no overlap anywhere; once home, a 1 mm straight pull overlaps the
ledges (it holds). `protocol.test.ts`: only a hook joint takes a slide direction. `connect.spec.ts`: a face too
small for the size is refused with what to change; apply, the fitting instructions, turning them from History.
Screenshots in both themes.

Local gate: 177 engine tests, typecheck, 88 unit tests, 182/182 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Phase 4, Connect: per-joint checks, 2026-12-01

Every joint in the gallery now has an engine test made through Connect (`connect.rs`):

- **Fit:** snap tab, tab & slot, hook, printed connector (each clip in both sockets) and the three rails can each move
  half their clearance across the joined face, to 0.006 mm, with nothing overlapping at rest. Rails are measured with
  no detent, whose dimple is deliberately closer to hold the slide. Pegs and screws were already measured.
- **Dovetail bug, found by this and fixed:** side to side a new sliding-fit dovetail had 0.087 mm per side, not
  0.15, so it was tighter than chosen. The groove's depth clearance moved only the top corners straight down, tilting
  the flanks in. This is as SimpleCAD 0.4 did it. New dovetail steps (marked `parallel_flanks`) keep the flanks
  parallel; saved steps rebuild as before (`joints.rs` still matches 0.4.4).
- **Hinges:** pin, print-in-place and snap-on each change both parts, don't overlap, and have half the clearance round
  what turns. A living hinge joins parts that stand apart into one.
- **Threaded:** the pair meshes as built (no overlap), screws a full turn clear, and half a pitch along without
  turning collides.

Window: `connect.spec.ts` also checks one Undo gives both parts back, and passes at 800×600 and 1024×600.
`panels.spec.ts` opens the Screws and Hook & slot panels with everything under More… at 800×600, 1600×1000 and 200%.

Local gate: 180 engine tests, typecheck, 88 unit tests, 183/183 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Phase 4, Connect: placing joints, 2026-12-01

Clips, hooks, pegs, screws and printed connectors can be placed by hand on the face where the parts meet. The
preview rates every joint (fits, thin wall, or won't fit with the reason) without refusing; Apply refuses what it
always refused, and the window waits to offer it until every joint fits. A dot per joint is dragged across the face,
snapping within 8 pixels to the middle of where the parts meet and into line with another joint or its mirror image
(Shift stops the snapping). A dot dropped where it won't fit goes back, saying why. Under Positions: type U and V
from that middle, add, copy, remove, mirror either way, space evenly, or go back to the automatic layout. Clips can
be turned, pegs given their own diameter and length, and the parts shown apart. History's Edit shows the same dots
and list. New fit text says whether clearances were measured on the printer or are shipped estimates.

Found and fixed on the way:

- A History edit that changed how many printed connectors a joint makes kept the old list of parts, so new
  connectors were never listed (to print) although History said they were made.
- Positions are saved from the middle of the second part's face; the window now works from the middle of the area
  the parts share, which can be a corner of that face.

Tests (`joint_spots.rs`): ratings and unchanged refusals; the automatic layout read back as hand-placed positions
builds the identical joint (peg, snap tab, screw, hook), all rated as fitting; History moving, adding and removing
spots and going back to automatic; connector parts following the count; peg sizes and turning, from History too; the
apart view. `jointSpots.test.ts`: add, copy, mirror, spacing and snapping, including a shared area in a corner of the
face. `protocol.test.ts`: positions, sizes and the preview-only settings, including 64 positions in a History edit.
`connect.spec.ts`: drag, Shift, snap, typing, put-back, Apply waiting, apart, and the same from History with one
Undo.

Limits:

- A joint moved by hand still takes its direction from the nearest edge of the shared area (as 0.4 did), so dragging
  one across the face's diagonal turns it a quarter turn; the turn field adds to that. Hooks keep one direction.
- Snapping is to the shared area and the other joints, not to features of the parts (hole centres, corners).
- Snap-tab, tab & slot and hook sizes come from the three size presets; peg and screw sizes can be set.
- Fits are Snug, Sliding, Press and Loose, with Easy, Standard and Firm holds for snaps; there's no separate
  "permanent" preset. Rails are laid out by direction and aren't dragged; hinges follow their edge, threads their
  cylinder.

Screenshots in both themes at 800×600 and 1024×728. Local gate: 187 engine tests, typecheck, 98 unit tests,
184/184 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 10: copy, cut, paste and duplicate, 2026-12-01

A copy is a small project of its own: the chosen parts, any group whose every part is chosen, the steps that made
them with their saved results, the named values and imported files those use. Pasting imports it, as 0.4 did:
every name, step and part gets its own, a taken value name gets `_copy`, and nothing is rebuilt. A part with a step
waiting to be repaired is copied as the solid it shows, and the message says so. Ctrl+C/X/V/D and the part's
right-click menu; like Delete they wait while a tool or History edit is open, and leave text fields (and
highlighted text) to the system. Cut copies, then deletes as Delete does, asking when other steps use the part;
Cancel keeps it (still copied). Paste is one Undo, recorded with what it pasted, so a restarted engine replays it
whatever the clipboard holds by then. The copy is on the system clipboard with the part names as plain text; what is
read back is checked like any imported project.

Also fixed, found while taking screenshots: when the graphics context was lost and then restored (a driver reset,
sleep, or the test screen's software graphics starting up), the view stayed blank until the pointer moved over it;
the real screen was blank, not only the capture. It now redraws (`display.spec.ts` forces a loss and restore: fails
without the fix).

Found and fixed on the way, in importing projects too (paste is an import): a part whose history kept shapes (a
delete that kept what it built) lost the kept shape's file, and, renamed, looked for it under the old name.

Tests: `clipboard.rs`, 0.4's clipboard tests ported (independent editable copies, nested groups, one Undo, a split
half without its twin and without running the split again, cut-and-rounded copies after save and without their
source, a joint's connectors, counting on from earlier copies) plus another project with an imported file and a
value, a part awaiting repair, a whole group, a kept shape pasted under a new name, and junk on the clipboard. `clipboard.spec.ts`: paste, chosen and
undone in one go; into a new project and after an engine crash with something else copied; cut, paste, and Cancel;
fields, open tools and Duplicate.

Checked against the 15 old projects (read-only): every part of every project copied and pasted into an empty
project and back into its own, volumes equal and all shapes there after saving and reopening; a later rebuild of a
pasted step failed nothing in an empty project. Parts copied as solids: Addi_Keychain's "Tube B" and three of
Spondge Holder's (that project's own history already fails to rebuild: 54 failures from its last step alone).

Limits: copying the biggest project (Atlas Box, about 100 MB copied) takes about 2 s, pasting it about 3 s, and the
first save after takes about 7 s to compress the new geometry, as importing it would. The clipboard format only
carries between SimpleCAD windows; other programs get the names. Cmd+C/X/V/D on a real Mac are unchecked: automated
tests send keys straight into the window, past the macOS Edit menu.

Screenshots of the part menu at 800×600 and 1024×728 in both themes, and the Clip panel's dots beside it.
Local gate: 199 engine tests, typecheck, 98 unit tests, 189/189 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 11: making holes on flat faces, 2026-12-01

The brief's complaint reproduced first: a hole made after clicking a cylinder's top went where it was clicked,
breaking out of its side (`holes.spec.ts` failed with the volume off by over 1000 mm³). A new hole now goes in the
middle of the face; where the middle is empty (a ring, an L), where it was clicked. Places are saved on the face,
measured from its middle, so they follow it when an earlier step moves the part; one step can drill several. Holes
saved before, as a point in space, rebuild as before. The preview rates each place: off the face or on top of another
(can't be drilled: Apply refuses with the same words, and waits in the window), breaking the edge, running into
another, or leaving under 0.8 mm (warnings). Dots drag across the face with the joints' snapping, and positions are
typed, added, copied, removed, mirrored, spaced evenly or centred; History's Edit has the same. Fit view now also
brings a hole's or joint's dots out from under the panel.

Tests: `holes.rs` (the middle and the ring fallback, several places, an old point-saved hole, every rating with Apply
refusing, History moving places with a later fillet rebuilding), `holes.spec.ts` (the cylinder case; placing, typing,
dragging, off the face, History and Undo), at 1024×728 and 800×600 too.

Checked on the 15 old projects (read-only): a new hole on each part's three largest flat faces (154 faces) was
accepted everywhere but on parts already blocked by a step to repair; points known to be on those faces measured
within 1e-13 mm. A click from the display mesh can be off by more, so the face test allows 0.001 mm.

Limit: ratings look at the face, not at other features behind it. (Round sides, snapping to the parts' points and
measuring from elsewhere followed, below.)

Screenshots in both themes at 800×600 and 1024×728, every dot clear of the panel. Local gate: 207 engine tests,
typecheck, 98 unit tests, 191/191 packaged window tests with `--fail-on-flaky-tests`, `oracle.mjs check` 15/15
PASS, originals unchanged.

### Item 11: round sides, snapping and measuring from elsewhere, 2026-12-01

**Round sides.** A hole on a cylinder's side, outside or inside a bore, goes where it was clicked, aimed at the axis.
The panel shows its angle and its distance along the side from the end that was lower when it was made (a bore drilled
from the top counts from its bottom too); both can be typed, and the dot slides along the axis. History's Edit changes
both. Such steps are marked `curved`, so no saved step rebuilds differently. Too wide for the side is refused; past or near an end warns;
off the face is refused. A countersink in a bore keeps its width at the wall and its angle, though the drill has to
start inside the bore. The Hole tool is now offered on a selected cylinder (not on balls or cones: opened there by other means, it says to
pick a flat face or a round side, and Apply waits).

**Turning with the part.** A first version measured a round side's angle from the world's X or Z, so a hole stayed put
when an earlier Rotate turned the part under it (tests failed; flat-face places already turned with it). The angle now
counts from the cylinder's own zero, and the step keeps which end the distance counts from (`far_end`), so turning the
part, upside down included, carries the hole along.

**Snapping and measuring.** A dragged hole (and a dragged joint) catches on any visible part's circle centres, corners
and edge middles that lie on the face (not far off it, in the same plane), following the snap-type switches; Shift
still places freely. A saved hole's own
rim is no target while it is edited. "Measure from" sets where a hole's typed U and V count from: the face's middle,
the face's lower sides (on a rectangle, its distances from two edges), or any of up to 60 of those points. It changes
only the numbers shown, and isn't saved.

**Found and fixed on the way:** a preview in which nothing could be drilled (one hole, typed off the face) failed with
"The face operation produced no geometry" and lost its rating (also on flat faces, in the commit before). A saved
hole or joint whose dot was outside the view stayed outside it, and moving the view to dots far off it overshot to
the other side.

Tests: `holes.rs` (round side and bore directions, History moving along, too wide, ends and past the end, the lower
end, the countersink's angle, recessed and threaded styles, a preview with nothing to drill, flat and round holes
turning with the part), `jointSpots.test.ts`
(which points count, point snapping, Shift), `holes.spec.ts` (a hole on a round side through dragging, History and
Undo; snapping to an edge's middle, each "Measure from", no catch on its own rim, the view brought back to a
hole, and no Hole on a ball); `holes.spec.ts` and `connect.spec.ts` at 1024×728 and 800×600 too. Screenshots in both themes.

Limits: a round side takes one hole per step, its angle is typed (the dot slides along only), and it must stay on the
face that was clicked (some imports split a cylinder into halves). Holes go straight in (square to a flat face, toward a
round side's axis); tilted holes aren't offered. Round-side ratings check the middle of the hole and the face's ends,
not slots or openings beside it. The snap points of a part as large as Atlas Box take about 0.6 s to read the first
time (after the first rated preview, then kept until the model changes).

Local gate (with the fixes above and the menu fix below): 217 engine tests, typecheck, 100 unit tests, 195/195
packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 12: editing holes that already exist, 2026-12-01

**Holes saved the old way.** 0.6.0 saved a hole as a point in the model, with no places to move. History's Edit now
shows where that point lies on its face: one dot, which can be dragged or typed like any other, and a warning, never a
block, if the face has since left the point behind. Moved, it is saved as a place on the face; a size changed alone
leaves the step as it was saved (`holes.rs`). On your 15 projects (read-only, in memory) the 3 saved holes (one in Addi
Keychain, two in Spondge Holder) all report place (0, 0), and converting each leaves every body's volume as it was.
Their histories have other steps blocked, as before.

**Several holes at once.** Holes can be ticked in the list, or with Ctrl or Cmd and a click on a dot. Dragging a ticked
dot moves all the ticked ones by the same step; Centre moves the group so its box is about the face's middle (it used
to replace all the holes with one, and a new hole had no Undo inside the panel to get them back); Line up U and Line up
V give them their average U or V; Space evenly, Copy selected and Remove selected act on them. With none ticked they act
on all. A dropped group is put back, with the reason, if any of it won't fit. Ctrl or Cmd ticks on a click that doesn't
move; a Ctrl drag is still a drag in fine steps.

**Choosing a hole in the model.** Clicking a hole's wall offers "Edit hole" in the selection bar, which opens that
Hole step in History with the hole's own dot ticked. The window finds the step by trying each Hole step a little wider
and seeing whose hole changes on that axis, so it holds when the part has moved or holes are alike; the button is shown
only when a step was found. Limits: it finds a hole by its main wall (the diameter), not a counterbore's or
countersink's recess or a thread's wall; two Hole steps on one axis both match and the first opens; holes cut by other
steps (a sketch, Subtract) aren't Hole steps. It costs about one rebuild per Hole step; no large project of yours has
one to time.

**When it breaks something after it.** A fillet on a hole's rim, with the hole moved off that rim, reports "The edge
this feature was built on can no longer be found" on the fillet, with Keep this shape and Repair input (`holes.rs`).

Tests: `holes.rs` (the old-way hole shown and converted unchanged; its off-face warning; a later step naming itself),
`jointSpots.test.ts` (centre, line up, space, copy, remove and move as a group), `holes.spec.ts` (the group, and Undo
through Apply; `fixtures/old-hole.scad3`, a hole saved the old way (written by the current engine as a `position` step; the real
0.6.0 files are the projects above), edited and moved; the walls of two holes each
opening their own step, with its dot ticked), at 1024×728 and 800×600 too. Screenshots in both themes.

Found on the way, from the Apple silicon and Intel Macs in dry run 46726499853: a threaded M20 hole takes the engine
1.3 s, so on the slowest runner its preview and then the step could pass the five seconds `matching-part.spec.ts` gave
it (the test now lets the preview finish and gives the step 30 s). A Stack & Place test on Apple silicon found Command
search still open after choosing a command; not reproduced, and the traces hold nothing of the page, so the helper now
records the dialog's contents if it happens again.

Local gate: 220 engine tests, typecheck, 104 unit tests, 198/198 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 13: textures on several faces, edited and removed from the face, 2026-12-01

**Several faces.** The Texture panel lists the part's other faces (under "Other faces of this part"); the ones ticked
are textured in the same step, which then holds a list of faces (`faces`). Only a step made that way has the list: the
12 Texture steps in your projects (4 each in Addi Glasses Holder, Dish Soap Holder and Spondge Holder, one face apiece)
rebuild as they always did. Editing the step changes the pattern on every face it covers, and deleting it takes it off
them all, as one step. Adding or removing faces of a saved step isn't offered: delete it and texture again. A pattern
keeps clear of its face's edges, so each face is textured in turn on the part as the one before left it
(`textures.rs`: two faces together add what each adds alone; editing the depth does the same to both).
The faces ticked are numbered across every shown part in the window; the step keeps each as its own part numbers it
(a first version passed them on unconverted, which only the starter box's matching numbers hid: `textures.spec.ts` now
textures a second box, checks the first is untouched and that the step replays after the engine restarts).

**From the face.** Choosing a textured face (a face of the step, or the base it sits on) offers "Edit texture", which
opens the newest Texture step that made it, and "Remove texture", which deletes that step (a step that something later
depends on asks first, as for any step). The window finds the step by trying each Texture step at 1.1 times its size and
seeing whose face as clicked is gone, one step per request, newest first, after a 0.3 s pause, and stopping if another
face is chosen. It, and the hole lookup, only run while no tool or History edit is open, so they never queue rebuilds
around a tool's own preview. A try in which the texture step itself fails says nothing. On your Addi Glasses Holder the texture's
face led to its step in about 5 s (four steps tried); three other large faces led nowhere, after the same four; each
try is 0.5–3 s there. Dish Soap Holder's steps rebuild with later steps failing at the new size (they depend on the
texture), which is allowed; Spondge Holder's are on blocked parts and refuse edits, as everything there does.

**Face or part.** The panel says a texture is geometry on the faces and a part's colour is set for the whole part
(colours: item 14). Undo, redo, saving and reopening are those of any step.

Tests: `textures.rs` (several faces in one step and no list for one; editing both; a scaled size builds),
`textures.spec.ts` (texturing two faces in one step; from either face to the step; a face it didn't touch offering
nothing; Edit texture changing both; Remove texture taking both off), at 1024×728 and 800×600 too. Screenshots in both
themes.

The first full run found the list of other faces had a scrollbar of its own, which `panels.spec.ts` forbids (one scroll
area per panel): it now has none, and lists the 24 largest faces.

**Found by the gate: a keyboard shortcut could miss.** `clipboard.spec.ts`'s New-after-Copy test failed about 1 run in
15 (3 of 43): Ctrl+N, pressed as "Copied Box2." appeared, did nothing, and pressed again it worked. The window's key
handler was attached afresh by an effect after every draw, which runs a moment after the page changes; a key in that
moment acted on the state before, in which the copy was still running. A new test sends the key from the page as the
message appears (failed every time); the handler now reads the newest state from the draw itself (30 of 30 passes).
`useNudge`'s arrow keys attach the same way and were not changed.

Local gate: 223 engine tests, typecheck, 104 unit tests, 202/202 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 14: part colours and opacity, 2026-12-01

**What it does.** A part can be given its own colour and opacity (the Colour tool: the palette button on the selection
bar, or Colour in command search), for one or several chosen parts at once. The panel has preset colours, a picker, a
hex field, red/green/blue fields, an opacity slider and field, "Reset to default", and the colours used lately. What it
would give is shown in the view before Apply. A colour belongs to the whole part; the panel says a texture is geometry
on a face, and X-ray and wireframe draw the part as they do whatever its colour (a part drawn as X-ray keeps its
colour for when it is solid again).

**Kept.** The colour is the part's own `color` in the file and the opacity its `metadata.opacity` (written
`#rrggbb`; 1 isn't stored). None of the 68 parts in your 15 projects has either, so nothing saved changes. It is one
step of the model's undo history (Undo and Redo, `appearance.rs`), kept when an earlier step is edited and the part
rebuilds, saved and reopened, replayed after the engine restarts (`appearance.spec.ts`), and goes with a part when it
is copied, pasted or duplicated (`clipboard.rs`). A split's two halves start with the look of the part it split; each
can be changed after. Imported `.scad3` parts come in by the same path as a paste.

**Seen.** Solid parts with a look are drawn apart, one mesh for each look; those below full opacity are drawn after the
rest, see-through. A chosen part and a chosen face are marked in blue (amber up to 0.9), unless the part is nearly that
colour: then amber, and a third colour for blue and amber together, always standing at least 120 steps of red, green and
blue apart where one can (`display.test.ts`; the window test colours two parts blue, chooses one and finds the mark amber).

**Export.** A 3MF carries each part's colour and opacity (a `basematerials` table, a part pointing at its entry; parts
with neither have none): checked in the file by `export.rs` and by `appearance.spec.ts` on the real export. STL, OBJ and
STEP as SimpleCAD writes them have no colour to carry.

**Recent colours** are kept in the settings (at most eight, newest first, sanitised on load: settings saved before it
load with none).

Limits: a part drawn while it is dragged (Move, Arrange) is the default colour until it is dropped; colours show on
solid parts only (X-ray and wireframe stay neutral); several translucent parts are drawn in one pass, so ones that
overlap aren't ordered by depth; the Bodies list doesn't show a colour swatch.

Tests: `appearance.rs` (setting, validation, saved and reopened, kept through an edit, Undo and Redo), `clipboard.rs`
(a pasted part keeps its look; a split's halves inherit it), `export.rs`, `display.test.ts`, `preferences.test.ts`,
`appearance.spec.ts` (colour and opacity shown before Apply, Undo/Redo, restart, reset; hex, RGB and recent colours,
X-ray; several parts and the mark on amber; the 3MF), at 1024×728 and 800×600 too. Screenshots in both themes.
Found by the checks: two of the new tests' `&[x.clone()]` slices were flagged by clippy (`slice::from_ref`).

Local gate: 228 engine tests, typecheck, 109 unit tests, 206/206 packaged window tests with
`--fail-on-flaky-tests` (built with the updated packaging tools), `oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 15: names, standard views and the view's switches, 2026-12-01

**Rename.** A part or a group is renamed in the Bodies list: F2 on the one chosen (or on a group whose parts are all
chosen), or Rename in its right-click menu, then Enter (Escape leaves it). The name is changed everywhere it is kept
(0.2.0's `rename_body`): the steps that wrote it or use it and the one that carries its name, its faces' references, the
groups it is in. The cached result of each step follows to its new signature, so **nothing rebuilds**. A name already
taken, empty, with line breaks or over 64 characters is refused with the reason and stays to be fixed. One undo; it
replays after an engine restart, and a part hidden before it is hidden after. Checked on all 15 of your projects (read-only,
in memory), the first and the last part of each renamed: every part's volume and every step's failure are as before,
none rebuilt, 0 to 215 ms each (25 renames; `rename.rs` has the box, fillet and second box case, undo, refusals and a
group).

**Views.** A Views menu in the toolbar (the camera) has Front, Back, Left, Right, Top, Bottom and Isometric, which look
from that side at the same distance, Fit view, Fit selection (the chosen parts or the chosen face's part), and
switches for Parallel view, Grid and Snap to steps, with check marks. Each is also a command in command search (so the
shortcut settings, item 16, can bind them). Grid, Parallel view and Snap are settings, kept between sessions (settings
saved before them load with the grid on and the view in perspective; `preferences.test.ts`).

**Parallel view** is a 1° view from 36 times as far, so each part is drawn the size it is: the near and far sides of a
part differ by about 1.5% at the distance Fit view leaves the camera (132 part-radii), which is as parallel as the eye can
tell, not an orthographic matrix. The wheel there narrows or widens the view (about 5% a notch) and does not move the
camera; moving it in would bring perspective back as it zoomed (a first version did: from 13 radii the sides would
differ by 15%, and the test of ten notches in failed until the camera stopped moving). Fit view starts the view over at
1°; leaving the view converts from the width it has then, so the parts keep their size. A chosen part's arrows are about
as large on screen as in perspective, and dragging one moves the part (`views.spec.ts`).

Tests: `rename.rs`, `preferences.test.ts`, `views.spec.ts` (rename by F2 and the menu, Escape, a refused name, Undo and
Redo, restart; each side's direction and distance, as commands too; Fit selection moving the view to the part chosen;
the parallel view's distance and its return; Grid and Snap as switches), at 1024×728 and 800×600 too. Screenshots in
both themes.

Limits: a standard view turns the camera and keeps what it looks at (it does not move to fit the model: Fit view does);
renaming a step (History's names) is not offered, only parts and groups; the History step that made a part is renamed
with it only when it carried the same name.

Local gate: 231 engine tests, typecheck, 110 unit tests, 209/209 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 16: controls, 2026-12-01

**Settings > Controls** (a second section beside General) sets every command's shortcut and what each mouse button does.

*Keyboard.* `shared/commands.ts` is now the one registry: each command has a label, a default shortcut and whether it works
while typing in a field (`global`: new, open, save, save as, import, settings, slicer, updates, command search; the rest are for the
view and stand down in a field, as before). It gained the commands the brief names that were only buttons: X-ray,
Wireframe and Hide or show parts (toggles), and Subtract, Join, Intersect, Group, Ungroup and Hide, which were bar tools
only; they are in command search and have no shortcut until one is given. `useShortcuts` has no key list of its own any
more: it reads each command's shortcut as set. A shortcut is recorded by pressing it (`shortcutOf`): the key itself, not
what a layout types on it (Shift+1 is Shift and 1, not "!"; unit tests for digits and punctuation), Mod meaning Command
on a Mac and Ctrl elsewhere. A mouse button past the three main ones (Back, Forward, Button 6 and up), alone or with a
modifier, can be a command's shortcut: Back as Undo.

*Mouse.* Eight actions: Orbit, Pan, Zoom by dragging, Box select, Box select adding, Select, Add to the selection, Context
menu, each with one or more bindings (a button, with Ctrl/Command, Shift or Alt). The defaults are what the window did
before (left turns, Shift or Ctrl and left, or middle, pans, Shift and middle turns, right draws a box, Shift or Ctrl and
right adds to it, a short right click opens the menu). A press is matched exactly to its button and modifiers, in
`press` (capture phase), and only that press's button is handed to the camera controls. **The camera controls swap turning
and panning under Shift, Ctrl and Command; `controlsAction` asks for the other one there, so the gesture bound is the
gesture made** (unit-tested for every case, and in the window against the real controls: left, Shift+left, Ctrl+left,
middle, Shift+middle, then after rebinding). Two drags cannot share a button and modifiers; neither can two clicks; a click
and a drag can (a short press is a click, a long one a drag, as it has always been with select and orbit).

*Clashes and what cannot be bound.* A shortcut or binding another command has is refused with the command named, and
offered as "Give it to ..." (which empties the other): the message is under the row it is about. Enter, Escape, Tab, the
arrow keys (parts nudge), the left, middle and right buttons as shortcuts (they are the view's), and what the system uses
(Ctrl/Cmd+Q, W, M, H, F11, Alt+F4) are reserved, with the reason. Plain Backspace is reserved (it deletes, as Delete does:
a Mac has no Delete key). The extra buttons can't be given to the view's drags and clicks (the camera controls ignore
them). On a Mac, Option with a letter is recorded and matched by the key, not the character it types (`∑`, `ß`, a dead key):
unit-tested with those events, which Playwright cannot produce. On a Mac, Ctrl with the mouse is a right click: not offered, and said.

*Settings files.* Saved with the rest of the settings (`shortcuts`, `mouse`); settings from before them load with every
default. Each load runs one sanitiser (`sanitiseShortcuts`, `sanitiseMouse`): unknown commands, anything that isn't a
shortcut, reserved keys, and anything given to two commands are dropped, and a clash is settled one way (the one that asks
keeps it; the default holder goes without), so a damaged or hand-edited file can't take the keys away. Reset one control,
or all (asks twice). **A profile is a file** (`SimpleCAD controls.json`, `format`, `version`, `shortcuts`, `mouse`) through the
main process's file dialogs; an imported file is untrusted: size-capped (read: 800 kB; parsed: 200,000 characters),
parsed, version-checked (a newer one is refused), run through the same sanitiser, and what was left out is said.

*Typing.* The view's shortcuts stand down in a field (checked: "gg" in the rename field types, the grid stays), and
while the sketch editor, a menu, command search or a dialog is open, as before. **A key that types never acts in a field,
even a global command's or Command search's** (`safeInField`: only Ctrl/Command or Alt with a key, a function key or an
extra mouse button may): found in review, where Command search on "/" could no longer type "/" in a rename field, in its
own box (it closed the box) or in Settings; the test fails on the first version and passes on the fix. The arrow-key nudge now acts on the render's own state, as the shortcuts do (it re-attached its handler after
each render, the race fixed in `058f7bf`).

*Zoom by dragging* in the parallel view (where the camera controls' own zoom is off, as the wheel's is) narrows or widens the
view at the camera controls' own rate; in perspective it is theirs (`controls.spec.ts`, both).

*Commands that were buttons only* (X-ray, Wireframe, Hide or show parts) each run and run back in the window; a hidden part
can be chosen again from the Bodies list, so Hide or show shows it.

Tests: `commands.test.ts` (every action of §13 mapped to the command or mouse action that carries it; the defaults sound),
`controls.test.ts` (26: keys, shifted keys, reserved, clashes, sanitising, profiles, mouse binding, the camera
swap, mouse clashes), `preferences.test.ts` (damaged settings), `controls.spec.ts` (6, each at 1024×728 and 800×600: a
rebound key works and the old one stops; a clash and a reserved key refused with the reason; Escape ends a recording
and leaves Settings open; reset one and all; kept across a restart with the same user data; typing; orbit moved to the
right button, left then does nothing, box select and the right-click menu still work; Back as Undo, Ctrl+Forward as
Redo, Forward alone nothing; a profile written, read back, a mixed file giving the rest and naming what it left out,
files that are not controls files, newer, or too large; turning and panning swapped and rebound; a key that types is not taken in a field; X-ray, Wireframe and Hide or show; zoom by dragging).
Screenshots of the
page in both themes at 800×600, 1024×728 and 1440×900.

**The default application menu.** The app sets no menu of its own, so Electron's default is installed on every system:
Quit, Undo/Redo/Cut/Copy/Paste/Select All, **Reload (Ctrl+R), Force Reload, Developer Tools (Ctrl+Shift+I)**, zoom
(Ctrl+0, +, -), Full Screen (F11), Minimize and Close (Ctrl+W) (listed from `Menu.getApplicationMenu()`). Playwright's keys go
straight to the page and never reach it, so no window test can show how a real key meets it. Checked on **Linux with real X
key events** (`app/tests/probes/real-keys`, XTest on the Xvfb display): with nothing bound, Ctrl+R **reloads the window** (the
menu's Reload; whether unsaved work comes back after it was **not checked**, so a stray Ctrl+R may lose work: **open,
proposed for the user**: remove the menu's Reload and Developer Tools items in the packaged app); with Ctrl+R bound to Grid in Settings, the page takes the key first and the menu does not fire. So on Linux a key
that is rebound works even where the menu owns it, and the menu's keys need not be reserved. Windows uses the same Chromium
path and is not checked; **macOS is not checked** (AppKit offers key equivalents to the menu in its own order), so Cmd+Z, X,
C, V and A rebinding may not take there, and that is a real limit until it is run on a Mac.

Other limits: a binding is one button with modifiers: two buttons pressed together (the brief's "mouse-button combos"
beyond a modifier) are not supported. Back and Forward are tested with the events a browser sends, not a real mouse.
"Hold Shift while measuring" takes the point under the pointer only while Shift and the left button stay a click (select)
action: given to Orbit, as the swap test does, it ends. Double-click to open a part, the gizmo handles (left button), the
wheel, Escape cancelling a drag, Shift to place freely and Ctrl for fine steps are fixed, not bindable. Only the three main
buttons drive the view. One recorded binding replaces the list (Add keeps the others). A shortcut with a modifier the
system uses (Alt on some desktops) may be taken by it.

Local gate (after the review fixes): 231 engine tests, typecheck, 163 unit tests, 219/219 packaged window tests with
`--fail-on-flaky-tests`, `oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 17: Measure, 2026-12-01

**What Measure already did** (`measure.rs`, the panel and the viewport's point picking), listed before anything was added:
two clicked points on the model (snapped on the exact geometry): Distance, ΔX, ΔY, ΔZ; one body: Volume, Surface area,
Bounding box, Centre of mass; one face: Area, and for a flat face Centre, Normal, Extent, for a cylinder Diameter,
Radius, Length, Axis; one edge: Length, and for a circle Radius, Diameter; a corner: Position; any two: Minimum
distance (or Touching), Centre distance, ΔX, ΔY, ΔZ between their centres, and the Angle between two flat faces; three
or more: Overall extent. Checked against the brief's list (§15), the gaps were:

| Brief | Before | Now |
|---|---|---|
| Hole-to-hole centre distance | "Centre distance" ran between the *middles* of the two axes, so two holes of different depth, or two shafts of different height, read wrong (a 50 mm spacing read 50.6 mm) | **Axis distance**, the shortest distance between the two axes (parallel or skew), and **Axis angle** where they are not parallel |
| Face-to-face distance | "Minimum distance" is the nearest the two faces come; for parallel faces that do not overlap it is the diagonal | **Distance between planes** for parallel flat faces (a 15 mm gap between planes that read 25 mm nearest) |
| Angles | flat faces only | two straight edges: **Angle** at the corner they share (0 to 180°), else **Angle between lines** (0 to 90°); two axes: Axis angle |
| Radius, diameter | cylinders and circular edges | a ball's face too (Radius, Diameter) |

The rest of the brief's list (point-to-point distance, edge length, minimum distance between objects, surface area,
volume, X/Y/Z components) was already there and is unchanged; the readings are the engine's own, from the exact shapes,
none from the screen.

Tests: `measure.rs` (6, each against shapes of known size: a 40 × 30 × 20 box's volume 24,000, area 5,200, edge 40,
top face 1,200; two axes 50 apart whose middles are 8 apart in height read 50 and, as before, 50.636 between middles;
skew axes 7 apart at 90°, and axes 5 apart at 30°; planes 15 apart with faces 25 apart; edges at 90° at a corner, at 90°
between skew lines, parallel at 0°; a ball of radius 7); `measure.spec.ts` (4, in the window at 1024×728 and 800×600 too:
the planes and the angle on a box; two cylinders 30 along and 40 across and 3 up read Axis distance 50 and Centre
distance 50.636; the ball's radius 7 and diameter 14; two clicked edges read an angle of 90° or 0°). Screenshots of the
panel in both themes at 800×600 and 1024×728: the readings fit the panel with no scrolling, as `panels.spec.ts` checks
for every panel.

Limits: "Centre distance" between two round faces is still between their middles (Axis distance is the spacing; the
panel shows both); a circular edge (a hole's rim) has no axis distance, only the distance between rim centres, right
where the rims lie in one plane; no angle between a face and an edge or an axis; no radius for cones and tori; the
components ΔX, ΔY, ΔZ are between the two centres, not between the nearest points; the Bounding box reads 2×10⁻⁷ mm
over (OCCT widens bounds by the shape's tolerance), which three decimals hide. Not run on your projects' holes: the
cylinder faces the Hole tool makes are the same kind of face the tests measure.

Local gate: 237 engine tests, typecheck, 163 unit tests, 223/223 packaged window tests with `--fail-on-flaky-tests`,
`oracle.mjs check` 15/15 PASS, originals unchanged.

### Item 18: simplicity, a beginner's walk through each workflow, 2026-12-02

Walked as a beginner at 1024×728 (the 800×600 and 1024×728 sizes are where a crowded screen shows first), from an empty
project: the empty start, a first shape, choosing the part, drilling a hole, choosing two parts, Stack, Align, Connect, the
File menu and command search, with a screenshot at each step; then Measure, Controls and the face bar again at 800×600
in both themes.

**What read well, and is left alone:** the empty start says what to do ("Add a shape, draw a sketch or import a model to
begin"); the shape panel is one form with its fields; the Hole panel opens on the diameter, selected, with what the dots
do and what Shift does in one line; Stack says what moves onto what and which faces it chose ("Setting down Box ·
Bottom (chosen for you). Click another face of a moving part to use it instead."); Connect lists each joint with a picture
and a sentence.

**Found and fixed:**
- **Thread was offered on anything round or flat** (a ball, a flat face); Apply then failed. Reproduced first
  (`ux.spec.ts`, "Thread is dimmed on a ball and on a flat face, and says why": it failed, the button enabled). Thread
  is now dimmed unless the chosen face is a cylinder (nothing chosen: still open, to choose in the panel).
- **A dimmed tool on the selection bar gave no reason.** The ribbon's did; the bar's did not (a dimmed button takes no
  pointer). The bar now wraps a dimmed tool that has a hint in the same tooltip, and the hint for Thread reads "Choose
  a round side, a shaft or a hole".
- **The Pull "Distance" box cut its own word** ("Distanc") at 1024 px; it is a little wider and shows it at 800×600
  too (checked in screenshots).

**Checked and not a fault:** a note kept from earlier said History's Edit pencil was ignored while the model was busy.
It is not: the click waits and the step opens when the model is ready (`waitingStep` in `App.tsx`; the list is
deliberately not dimmed while a step runs, for speed on hundreds of steps).

**One end-to-end window test per main workflow** (each one is a test that ran in the gate):

| Workflow | Test |
|---|---|
| Start empty, make a first part, save and reopen | `empty.spec.ts` "a new project is empty, takes a first shape, and saves and reopens either way" |
| Move, turn, pull, round an edge, delete, drill, cut, arrange, clip, resize, each within a click budget | `clicks.spec.ts` 1–10 and "all ten within 30" |
| Save, reopen, recover after a crash, close with unsaved work | `saves.spec.ts`, `recovery.spec.ts` "unsaved work is autosaved, and offered back after a crash" and "closing with unsaved work asks…" |
| Undo and Redo, history, edit a step | `history.spec.ts`, `ux.spec.ts` |
| Holes | `holes.spec.ts` (placed by dragging or typing, round sides, edited from History) |
| Combine, split, pattern, shell, fillet | `body-operations.spec.ts` |
| Sketch, extrude, loft, sweep | `sketch.spec.ts` |
| Thread and matching thread | `thread.spec.ts`, `matching-part.spec.ts`, `ux.spec.ts` (Thread dimmed) |
| Text and textures on faces | `textures.spec.ts`, `engine.spec.ts` |
| Stack, Align, Connect | `stack.spec.ts`, `align.spec.ts`, `connect.spec.ts` |
| Copy, cut, paste, duplicate | `clipboard.spec.ts` |
| Colours | `appearance.spec.ts` |
| Rename, views, parallel view | `views.spec.ts` |
| Delete a part others use | `delete.spec.ts` |
| Measure | `measure.spec.ts`, `engine.spec.ts` "measures a body and the spacing between two faces…" |
| Shortcuts and the mouse | `controls.spec.ts` |
| Export and import | `empty.spec.ts`, `engine.spec.ts`, `appearance.spec.ts` (3MF with colour) |

Limits: this was one reader's pass over the main screens on Linux at two sizes, not a study with new users; wording
across the less used tool panels (Draft, Vent, Section Replace, Hinge) was not re-read.

Local gate: 237 engine tests, typecheck, 163 unit tests, 221/224 packaged window tests, `oracle.mjs check` all PASS,
originals unchanged. The three that failed were the heavy threaded-thread tests (`matching-part.spec.ts` ×2,
`saves.spec.ts` "Matching Part on a flat face…") on a machine that was busy with other programs (load average 6 to 8, the
run taking 32 minutes where it takes 17): each passed on rerun alone, and the two specs together passed (15/15). The next
full gate is on a quiet machine.

### Performance, before and after (section 21), 2026-12-02

Where a comparable earlier figure exists; where it does not, that is said. All on this Linux laptop; the Windows, macOS and
native-Wayland figures have not been measured.

| What | Before | Now | Where it is written up |
|---|---|---|---|
| Open, all 14 benchmark projects (total) | 0.2.0 26.6 s, 0.4.4 23.8 s | 0.5.0 8.1 s; **not re-run for 0.7.0** | `v020-benchmark-comparison` (measured 2026-11-23) |
| Save, same projects | 0.2.0 47.3 s, 0.4.4 47.4 s | 0.5.0 23.8 s; not re-run | same |
| Peak memory, same projects | 0.2.0 6.5 GB, 0.4.4 7.2 GB | 0.5.0 2.3 GB; not re-run | same |
| Rebuild and undo against 0.2.0 | 0.2.0 fails most steps in 13 of the 14 (tools added later), so its times are skipped work | no baseline | same |
| Step time at 300 moves, Atlas Box (558 steps) | 0.6.0 264 ms | 67 ms | Phase 3 sections above |
| Save, nothing changed | 0.6.0 8,037 ms | 249 ms | Phase 3 |
| Resident memory per edit | 0.6.0 about 9.4 MB | about 0.75 MB | Phase 3 |
| Autosave snapshot after 300 edits | 3,192 ms | 591 ms | Phase 3 |
| Base snapshot, 2,950 edits | 6.8 s, 230 MB | 0.52 to 0.6 s, 114 MB | Phase 3 |
| Restore after an engine restart, 3,000 moves | 518 s | about 15 s (6.0 s from a kept base) | Phase 3 |
| Peak memory, 3,000 live edits | 2.5 GB | 1.83 GB | Phase 3 |
| Edit 101 and after | refused (100-edit limit) | no limit: 600 of 600 made; 3,000 mixed operations in the engine | Phase 3 |
| Undo past the kept states, 3,000 edits, p50 | 240 ms | **229 ms (p95 266, max 283)**; since then 105–136 ms | below, and UX overhaul, phase 8 |
| Undo, 1,500 edits | 145 ms | 125 ms | Phase 3 |

**Undo at 3,000 edits, where the time goes** (same probe, Atlas Box copy, 3,000 moves, then 60 undos timed alone;
temporary timers in the engine, removed again): of 229 ms, the engine's own history move is 182 and the window's step list
and bodies 47. In the engine: copying the model 32 ms, the patch 55 (two dependency graphs and three walks of every step),
the rebuild 83 (setup 25, the two dependent-step walks 9 and 14, taking the bodies' names 8, assembling 8), the moved copy 2.
Every one of them walks the whole step list; none is large alone, so no single fix reaches 150 ms. Cheap changes (the
walks do nothing for an empty set of failed steps, and could start at the first step changed) would take about 20 ms off.
**What would reach the target** is what this document said before: steps shared between the kept states rather than
copied, and the step list sent to the window as changes. That is a change to how a `Model` holds its steps, which every
part of the engine reads, so it is not done here; it is the largest open item for 0.7.0, with the native-Wayland
timing, which needs your display (steps in the final report).

### Long mixed session in the window, 2026-12-02

Probe `app/tests/probes/window-mixed.spec.ts` (not in the suite): the packaged app on the starter box, driven with the keyboard
and the bar, seeded: moves, push/pull, holes, duplicates, deletes, undo, redo (about 30% of attempts are refused by the
model or the selection and counted). **Run to about 2,800 operations without an error, a crash or a stuck window**; it was then
cut off by my tool session, so the run did not reach its own kill-and-recover step at that length. Per hundred operations
1.2 to 2.4 s each. The engine process grew with it: 223 MB at 100, 936 MB at 1,000, 2.2 GB at 1,700, 3.2 GB at 2,300, 4.0 GB at 2,800
(history 600 to 1,100 entries, 2 to 5 parts). **Memory is the finding:** a mixed session grows about 1.4 MB an operation here, against 0.75 MB for
moves alone, and was past the 4 GB aimed for at 2,800.
Kill and recovery were checked at shorter lengths in the window: after 40 operations and after 200 (191 entries, 5 parts),
the engine killed, the same parts, volume and step count came back (2.7 s and 5.0 s); and 600 moves on a real project earlier
(8.1 s). Open: the kill at 3,000 mixed operations, and why a mixed session keeps more per operation than moves.


## Application menu, 2026-12-02

Electron's default menu put Reload (Ctrl+R) and Developer Tools in every window. The app now sets its own menu: none on
Windows and Linux, and app, Edit and Window roles on a Mac (Cmd+C, V, Z keep working). Test: `ux.spec.ts`, "the application
menu has no Reload or Developer Tools" (failed before the change, passes after). Not checked on a real Mac or Windows.

**Apple silicon views failure, cause found (run 46882138242, `a9d4e32`).** The log of the failing test said "distance at the
start 0": the wait for the camera to settle accepted the camera before the first framing, which sits on its target and
holds still, so every later ratio was 0/0. The camera after Front view was right. The wait now needs a camera with a
distance above 0 (`views.spec.ts`, `settled`). Passes locally (4/4); the arm64 runner is to confirm.

## 0.9 Phase 1: Stack, Align and the other tools open before anything is chosen, 2026-12-06

The report: "stacking and alignment is not working… button stays greyed out". Cause: Stack & Place and Align were enabled
only once the parts were chosen (Align: two, the second Ctrl-clicked), and the open tool's own ribbon button turned dimmed
and unclickable. Tests chose parts first and opened tools from command search, so none clicked those ribbon buttons.

What changed:
- Stack & Place, Align, Connect, Join, Subtract and Intersect open once two parts are shown. Each panel says what to click.
  Stack: the first part clicked moves (Ctrl adds more), the next part clicked is where it goes. Align: while it is open a
  plain click adds a part (its whole group) or takes it away. Connect: two clicks.
- Chosen one by one, the last chosen is where Stack puts the others; chosen all at once (Ctrl+A, a box) the parts are clicked.
- An open tool's ribbon button stays lit and closes it.
- The ribbon, command search and keyboard shortcuts run the same action for every command (Arrange as Grid only from the
  selection bar), so Fillet, Chamfer and Clip take the clicked edges or faces from all three.
- A dimmed command says why in command search and the bar's ⋯ menu, not only in a tooltip.
- Align is refused for a part whose step lost an input, as Stack and Arrange were.
- A group's hidden members move with it in Stack and Align (they stayed behind, and the group came apart).
- Align's Space out keeps the First or Last chosen part still, as "Line up with" says (the lowest one stayed).
- Stack's drag no longer shows the arrow along the face's normal, whose move snapped back on release (axis-aligned faces;
  on a tilted face the three world arrows still show).
- Stack's number fields take a half-typed "-" or an empty field; a new place on the face starts with no gap.
- A Stack view-axis tie at the default corner view (top face, -X and +Y equally near) resolved by rounding: now the first
  axis wins unless another is clearly nearer (`align.rs`, unit test with nudged views, fails without the fix).
- A new engine request `extents` gives each part's exact box; tests read it through `window.simplecadDrill.extentsNow`.

Not changed: Center doesn't turn the part to meet the face (reported from reading the code, not reproduced). align.rs
ports 0.2.0 line for line, and changing it would rebuild saved projects differently. On the Phase 5 audit list to
reproduce. Also not done: the plan's removable chips for Align's parts; a second click on a part takes it away instead.
To revisit when Align moves into the inspector.

Results (isolated Xvfb, `nice`/`ionice`):
- stack, align, body-operations, connect, ux, clicks, empty at 1600x1000, on the committed code: 92 passed.
- The same at `SCAD_WINDOW=1024x728`: 90 passed, 1 skipped, 1 failed.
  - Align's "parts clicked in the view" is skipped at that size: the Align popover covers the parts. Phase 3 moves it into
    the inspector.
  - ux.spec "measures an edge it is clicked on, and the distance between two corners" fails at 1024x728 on the 0.8.0 code
    too (checked with the changes stashed): the second corner click adds nothing. Open; to look at when panels leave the
    view in Phase 3.
- New checks of where parts land, from exact extents: Stack from the ribbon with nothing chosen sets Box2 on Box's top,
  centred in X and Y; Align Left with two parts clicked in the view; a group with a hidden member lines up whole; a group
  whose first member is hidden stacks whole (both parts move by the same amount).
- Copies of all 15 Desktop projects opened in the new build (a probe, not kept): every one with two or more parts opens
  Stack and Align with nothing chosen and the click prompt; none has a blocked part. Addi_Keychain has a step that "Needs
  attention" (an input deleted in that file).
- vitest 164 passed; cargo test `scad` lib 44 passed; fmt and clippy clean.

## 0.9 Phase 2: accessory rail, switch knob cap and guard, saved shape profiles, 2026-12-06

The request: a 3D-printable cover for the sliding toggle switch on the UPS Atlas board, and a firearm accessory rail with
inputs for size and spacing, saved as custom profiles.

Sources and measurements (see `file-format.md` for the step inputs):
- The switch, measured from a scratchpad copy of `UPS Atlas.step` (board x 0..100, lower edge y −0.5, component face
  z −12.2): body 12.95 wide and 6.6 tall; slot 6.10 × 4.10; lever 3.90 × 3.90, 4.57 mm past the board edge (4.78 to its
  grip ridges). Travel about 1.8 mm, judged from the gap the model's lever leaves in the slot: to confirm with calipers.
  Neighbouring parts sit 13 mm either side, so the guard's tabs default to 6 mm.
- The rail: MIL-STD-1913 Figure 1 (Wikimedia Commons `File:M1913A_Rail_CrossSection.svg`): 21.21 wide, 15.67 top and
  neck, 45° bevels, 9.32 high; slots 5.23 wide, 10.01 apart, 3.00 deep (Wikipedia "Picatinny rail"). Weaver: 4.57 mm
  slots, no standard spacing (Shooting Times, 2010), so its preset sets only the slot width. Screw holes default to M3
  clearance (3.4 mm): a 4.5 mm hole does not fit the 4.78 mm flat between Picatinny slots.

What changed:
- Shape types `accessory_rail` ("Rail"), `switch_knob` ("Knob cap"), `switch_guard` ("Switch guard"), in a Functional
  group of the Shape gallery with the vent plate; History edits each.
- Every shape has a Profile list: the rail's two presets, then the user's saved settings (Save as…, Delete). Kept in
  preferences (at most 100; names of 40 characters or fewer; kinds and keys checked). A step stores the numbers only.
- A 0.8 build opening a file with these steps uses the saved results, or reports the step it cannot rebuild.

Results:
- cargo: 243 passed (5 new in `tests/accessories.rs`: bounds, exact volumes with 9, 10 and 8 slots, screw holes, the
  errors for impossible inputs, a History edit of the spacing); fmt and clippy clean.
- vitest 165 passed (a new preferences test for profiles).
- `accessories.spec.ts` at 1600x1000: a rail from the panel, both presets, a profile saved, kept across a restart and
  deleted; exact extents of all three shapes; the rail edited from History.
- 15 specs that use the Shape panel at `SCAD_WINDOW=1024x728`: 143 passed, 1 failed (the Measure test above, failing on
  0.8.0 too).

## 0.9 Phase 3: one slim top bar, a tool rail, and the inspector, 2026-12-06

The request: "simple modern and sleek… a clean look and use". The window had two bars over the view and tool panels
floating over the model, with code to move the view when a panel covered a handle.

What changed:
- **Top bar** (`toolbar "Project"`): the mark, File, the project's name; how the parts are drawn, Views, Fit view and
  command search; the theme switch and window controls. One bar where there were two.
- **Tool rail** (`ToolRail.tsx`, replacing `Ribbon.tsx`): Undo and Redo, then Create, Modify, Arrange, Combine and
  Inspect, 32 px buttons (28 on a short window) so it fits a 1024 × 728 window. Each group ends in a More menu with the
  rest of its kind, 34 commands that were only in command search. A dimmed tool says why in its tooltip and in More; an
  open tool's button is lit and closes it.
  - Deviation from the plan: Undo and Redo stay at the top of the rail, not in the top bar. About 60 test steps find
    them in `toolbar "Modeling tools"`, and they stay one click away.
  - Chamfer, Split and Group moved from the rail into their group's More menu (and stay on the selection bar).
- **Inspector**: 288 px. The open tool's panel is its first section, with its name and a × that closes it (Print check
  and Fit & Clearance too, which stay open beside other tools); then Bodies and History, always there.
- Panels left the view, so the code that kept them out of the way went: the pinned and docked panel placement, the
  view moving handles out from under a panel (`keepClear`, `clearHandles`), and the ribbon popover.
- Stack's Placement and gaps are back in view (5bd0cef hid them under More so the floating panel stayed short).
- Dark text on the amber of Stack's side cube (white failed contrast); Simple Viz's chart, pill and print styles removed;
  the three longest panel explanations cut to a line, the rest in a tooltip.

Not done from the plan: collapsing the inspector, a shared `ToolPanel` wrapper, the hard-coded tooltip colour.

Tests rewritten on purpose (they asserted the old layout): the rail's groups and its More menu (`ux.spec`), Align in
the inspector (`align.spec`), panels fit the inspector rather than the view (`panels.spec`), the small window's view
height, Arrange's and Stack's panels beside the view rather than docked in its corner, File in the top bar.

Results (isolated Xvfb, `nice`/`ionice`):
- 1600x1000, the 13 specs whose layout changed, on the Phase 3 build: 99 passed, 2 failed. Arrange's test asserted its
  panel docked in the view's corner (rewritten: beside the view). The rail test found the More menu's reason run into
  the name ("Section Replace· Show two bodies first"): a missing space, fixed.
- After those fixes, with Phase 4 built in: arrange, ux, body-operations, delete, measure, snapping, thread, panels,
  connect, stack, align: 101 passed.
- `SCAD_WINDOW=1024x728`, 21 specs with Phases 3 to 5 built in: 149 passed of 149. That includes ux.spec's Measure
  test, which failed at this size on 0.8.0 (the cause was not found; it passes since panels left the view), and Align's
  view-click test, skipped there in Phase 1.

## 0.9 Phase 4: section view, size and place, a start screen, the shortcut sheet, 2026-12-06

What changed:
- **Section view** (top bar, Views menu, command search): cuts the parts along X, Y or Z at a point set by a slider in
  the view's corner, keeping either side (Flip). The cut's insides are drawn slate so it reads as solid; nothing on the
  cut-away side can be picked. Not saved, and not a step. Not done: a handle on the plane in the view, and true caps
  (`ponytail:` notes in `ViewBar.tsx` and `Viewport.tsx`).
- **Size and position** (the inspector, while parts are chosen and no tool is open): the exact width, depth and height
  (the engine's `extents`, not the drawn mesh) and the low corner. A new size is a Scale step about the low corner, in
  proportion unless the lock is opened (then one side, and round holes become oval); a new position is a Move step.
  Several parts: their box, moved together; the size is read-only. History edits either kind of Scale step (its
  `factor`, or `sx`/`sy`/`sz`, now editable fields): before, a step without `factor` showed a Factor of 2 that did
  nothing, and History's form for a saved step showed defaults it never had.
- **Start screen**: in an empty, unsaved project, New shape, Open…, Import… and the last 8 projects opened or saved.
  The main process keeps that list (`recent-projects.json` in the app's data folder) and opens a project by path only
  from it; a project that has gone is shown dimmed and can be taken off the list.
- **Shortcut sheet** (`?`, i.e. Shift and the slash key, the File menu, command search): every command's key as set
  now, by File, Edit, View and Tools, and what the mouse does in the view; a button opens Settings.

Results:
- `features.spec.ts` at 1600x1000: 4 passed. Section view: a click on the cut-away top picks nothing, and flipped it
  does; no step is made. Size: 40 to 80 wide doubles the volume from the same low corner, History edits that step to
  3 times, Undo goes back; in proportion, half the height is an eighth of the volume and History shows its one factor;
  a new X moves the part and Undo puts it back. A project saved, the app restarted: the start screen lists it and
  opens it. `?` shows Undo's keys and the mouse.
- In the 1024x728 run above (149 of 149).

## 0.9 Phase 5: every tool tried, outcome tests, old projects, 2026-12-06

The request: "ensure all of the features actually work".

- **`rail.spec.ts`**: every rail button and More entry (51) in four states: an empty project, one part, one part
  chosen, two parts chosen. Each either opens something (a panel, a dialog, the rename field, a new step, the file
  chooser) and is put away again, or is dimmed and says why in its tooltip or menu text. None does nothing: 4 passed.
  It found Pattern Along Path in no menu (only command search; now under Create's More), the More menu's reason run
  into the name, and the inspector's × leaving Print check and Fit & Clearance open; all three fixed in Phase 3.
- **`outcomes.spec.ts`**, for tools that had no test of what they make; each also checks what one Undo leaves:
  Circular Pattern (4 copies, 96000 mm³), Intersect from the rail (a quarter of a ⌀10 cylinder, 235.62 mm³), Living
  and Snap-on hinges along a lid's back edge, Plane through Points from three corners of the box's top, Tangent Plane
  on a cylinder's side ("tangent to ⌀10.00"), and the theme switch through a restart. 7 passed at 1600x1000 and, with
  `rail.spec.ts`, 11 of 11 at 1024x728.
- **Found and fixed**:
  - Join, Subtract and Intersect opened from the rail with nothing chosen took parts only from clicks in the view; a
    click in the Bodies list did nothing. The list now picks the same way (the first part is kept).
  - A new width typed in the Size panel scaled by 1.99999999 for 80 over 40 (OCCT's box carries its tolerance); the
    size is read to 0.1 µm first (in Phase 4's commit).
- **Not a fault**: an undone step stays in History, dimmed, until something replaces it (for Redo); the hinge tests
  check the model and that the step can no longer be edited. Stack's Center places a part without turning it to face
  the target, as 0.2.0 did.
- **Command search staying open** after a choice (once, on the Apple silicon CI runner, above): not reproduced; the
  search closes before the command runs, and `command()` in `helpers.ts` reports what the dialog held if it happens.
- **Desktop projects**: `oracle.mjs check` with this branch's engine against the 0.6.0 record: 14 of 15 PASS. The
  15th, `Atlas Box.scad3`, was saved at 20:07 today, after the record, so it was recorded again with the 0.6.0 binary
  (`build/archive/oracle-0.6.0/scad`) into the scratchpad and checked: PASS. Every original's checksum is unchanged
  before and after.

## 0.9 Phase 6: version 0.9.0, pictures, the gate, 2026-12-06

- **Version** 0.9.0 in `app/package.json` and its lock file, `engine/Cargo.toml` and `Cargo.lock` (only the three crates'
  version lines), and the metainfo's releases; the CHANGELOG's 0.9.0 notes; `release.test.ts` 7 of 7.
- **0.7.0's notes** said both that a stray Ctrl+R no longer reloads and that it still does. The fix (`a9d4e32`) came
  after 0.7.0's version commit but before its tag, so the second line was the stale one and is gone.
- **The 11 specs not yet run on the new window** (appearance, clipboard, controls, display, engine, history, holes,
  matching-part, recovery, textures, views): 95 of 96 at 1600x1000. The one failure was a real regression. A hole
  edited after the view had been moved away left its handles out of sight: Phase 3 had removed 0.8.0's
  `clearHandles` with the floating-panel code, and it also brought handles that appeared off the view back into it.
  That part is back (`bringHandles`, for every model handle). After it: holes and connect 17 of 17, and ux, clicks,
  saves, matching-part, arrange, stack and body-operations 90 of 90.
- **Found while taking the pictures**: with a target picked, Stack's panel was wider than the inspector (icons on the
  three Placement buttons, and gap fields that grew past their columns), so the inspector scrolled sideways. The
  buttons are words only and the fields fit; `stack.spec.ts` now checks nothing in the inspector is wider than it.
  The Shape panel's "Choose saved settings…" was cut off; it is "Saved settings…".
- **One copy of an error**: with parts chosen, an error showed beside the selection bar and again in the status bar.
  It is in the status bar only (a tool's own error stays in its panel).
- **README pictures** (`tests/probes/readme-shots.spec.ts`, 1440x920, looked at before use): nine retaken in the new
  window, two new (section view, start screen). `controls.png` kept: its dialog has not changed.
- **Gate**: `cargo fmt --check`, clippy with `-D warnings`, `cargo test` (243 passed), typecheck, vitest (165),
  `npm run engine`, `npm run build`. After the last fixes: ux and tools 37 of 37.
- **The rail at the runners' size**: the Windows and macOS runners' screens shrink the window to about 1024x700
  (`helpers.ts`). There the rail overflowed by 30 px (by 2 px at 1024x728, so Phase 3's "fits 1024 × 728" was wrong),
  and its scrollbar was hidden, so Inspect's tools could not be reached and nothing said so. Its buttons are 26 px on
  a window under 780 px high (28 before), which fits 1024x700, and below about 690 px a thin scrollbar shows.
  `rail.spec.ts` checks the whole rail fits at 1024x700.
- **At 1024x700** (`SCAD_WINDOW`), with every fix above: holes, ux, clicks, saves, connect, body-operations, rail,
  stack, align, features and outcomes, 124 of 124.
- **Package**: `npm run dist` (version 0.9.0 in the app), then empty, features, accessories and rail against it
  (`SCAD_PACKAGED=release/linux-unpacked/simplecad`): 13 of 13.

Not done from the plan at this point: Extrude offered on the selection bar after a sketch is saved; the tests at
800x600 (only the rail was measured there: it scrolls); collapsing the inspector; a handle on the section plane in the
view. All four are in Phase 7.

## 0.9 Phase 7: the plan's last items, 2026-12-07

Each item and the test that checks it:

- **Extrude after a sketch.** Saving a new sketch puts Extrude and Revolve on the selection bar, with Sweep and Loft
  under its More button. A click on empty view space or Clear puts the bar away, and so does any change. Saving an
  edited sketch offers nothing, because its solid already exists. `sketch.spec.ts` extrudes from the bar and checks
  that the bar stays empty after an edit.
- **Hiding the inspector.** A "Side panel" button in the top bar (also in command search) hides the inspector, and
  the view takes the room. The inspector comes back while a tool is open, since the tool's settings are there.
  `features.spec.ts` checks that the view widens by more than 200 px, that Shape brings the inspector back, that
  Close puts it away again, and that a second click shows it.
- **The section cut's handle.** A dot in the middle of the cut drags it along its axis. It snaps to 0.1 mm, stays
  within the parts, and its reading shows the axis and the position. Escape puts the cut back where it was.
  `features.spec.ts` drags it 30 px up and checks the cut and the slider.
- **Undo and Redo** are in the top bar after the project's name, as the plan had them. This leaves the rail only
  the tools. 77 test lookups now look in `toolbar "Project"`.
- **Align's chosen parts** show as chips, each with a button that leaves the part out. `align.spec.ts` checks this.
- **Icons on every More entry**: Vent, Rename and 11 others had none. `rail.spec.ts` checks every entry for an icon.
- **Change in Settings** on the shortcut sheet opens Settings on Controls. `features.spec.ts` checks this.
- **No hard-coded colours.** Tooltips and the view's readings use `--tip` and `--tip-fg`, so the readings now follow
  the theme the way tooltips already did.
- **One panel anatomy.** Every panel that the rail opens has the sticky row of actions at the bottom. Print Check's
  row lacked it. `rail.spec.ts` checks every panel it opens in its four states.
- **800 x 600.** The window's minimum width was 960, so an 800 px window was really 960 px. It is now 800.

- **The Desktop projects against 0.8.0** (plan 5.5). The installed 0.8.0 rpm has only the Node addon, so `scad` was
  built from `v0.8.0` (`engine` and `data`, exported to a scratch folder with its own target). `oracle.mjs record`
  with it, then `check` with this branch's `scad` at 0.9.0: all 15 projects pass. Their hashes were the same before
  and after.
- **The release dry run on 140456b** (47753017907) failed in the four window jobs. Build, unit tests and audit
  passed. The failures were in the tests, not the app:
  - `extents()` asked the engine for the parts' boxes while a typed move was still landing. The engine answers "The
    model changed", and `expect.poll` does not retry a thrown error. This failed in every job; the helper now asks
    again.
  - On the Intel Mac runner, which has no WebGL and so no canvas, two tests waited on the canvas. They were the
    shortcut sheet's test and `stack.spec`'s `twoParts`. Neither needs it now. The new side-panel test measures the
    canvas, so it is `@viewport`.
  - On the Apple Silicon runner, the rail overflowed in "fits 1024 x 700": that screen shrinks the window below 700.
    With Undo and Redo in the top bar, the rail is two buttons shorter.
- **Full suite at 1600x1000** on the Phase 7 build: 249 of 250. The one failure was a rail lookup of Undo my rewrite
  missed (`empty.spec.ts`, a loop over the two names); fixed, 3 of 3.
- **Full suite at 1024x700**: 250 of 250.
- **Full suite at 800x600**: 249 of 250. The failure was real. The selection bar was wider than the 464 px view,
  so it ran under the inspector with its last button cut off. It also sat above the chosen part, across the part
  beside it, so a Shift-click on that part hit the bar (`ux.spec.ts`, the right-drag box test). Two fixes:
  - The bar is never wider than the view, and wraps.
  - Placed above or below the chosen part's handle, it must also clear the other shown parts' top-face points;
    otherwise it docks at the bottom.
  After both, the test passes at 800x600 (looked at: two rows at the bottom, clear of both boxes).
- **The rail at 800x600** overflowed by 31 px (550 of 519). Its buttons are 24 px on a window up to 640 px high (26
  up to 780, 32 above), and the More buttons are 14 px there. The rail fits, and `rail.spec.ts` checks the fit at
  1024x700 and 800x600. The tools need 550 px at 26 px buttons, so at 1024 wide they fit any window from about 631 px
  high. The macOS runner's window, which overflowed at 611, should fit now.
- **README pictures** retaken (`readme-shots.spec.ts`, 11 of 11, looked at). They show the new top bar, the section
  handle and Align's chips.

- **Gate** on the final tree: `cargo fmt --check`, clippy `-D warnings`, `cargo test` (243), typecheck, vitest (165),
  `npm run engine`, `npm run build`, `npm run dist`.
- **Full suite on the final build**: 251 of 251 at 1600x1000, 251 of 251 at 1024x700, 251 of 251 at 800x600. Against
  the package (`SCAD_PACKAGED`): empty, features, accessories and rail, 16 of 16.

## 0.10 Phase 1: magnets land flush, and a distance to retype, 2026-12-07

- **Flush.** Magnets measure the parts' exact boxes (the engine's `extents`, fetched once per model), not the display
  mesh. The mesh stopped up to 0.025 mm short of a round side. The catch is 10 px at any zoom: 0.2.0's 1 mm ceiling was
  two or three pixels on a large project seen whole, so a drag at hand speed passed the magnet. `snapping.spec.ts`,
  "a part dragged onto its neighbour lands flush", box to box and cylinder to box, gap within 1e-3 mm.
- **Retype the distance.** After a move is let go of, its distance stays beside the part as a field; Enter does that
  move again, as one step. Digits typed during a drag are read in the display unit. `snapping.spec.ts`, "after a drag,
  typing a distance beside the part moves it that far instead".

## 0.10 Phase 2: Stack beside or on top, the moving part's point, line up with a click, 2026-12-07

- Beside (the target's wall facing the moving part) or On top; a face clicked in the view still picks any other.
- "Moving part's point": which of its edges, or its middle, goes on the place chosen (`moving_horizontal`,
  `moving_vertical`). Unset, it is the face's own side, so saved placements rebuild exactly
  (`the_moving_parts_own_side_can_differ_from_the_faces`). 0.9.0 ignores the two inputs if it rebuilds such a step.
- Line up with a click sets the gaps from the next face clicked on another part.
- `stack.spec.ts`: "Beside or On top, and which point of the moving part lines up" and "line up with a click".

## 0.10 Phase 3: text dragged across its face, 2026-12-07

A handle on the text's middle while Text is open; dragged, the X and Y offsets follow (0.25 mm steps, Shift free), and a
click on the face puts the text there. The engine owns the frame (`text_axes`, used by the step and by `textFrame`).
`features.spec.ts`, "text is dragged across its face by its handle, and keeps where it was put". The 15 Desktop
projects still matched the 0.9.0 record.

## 0.10 Phase 4: textures show, 2026-12-07

"No visible pattern" was the light: the view's only light sat at the eye, so from the standard corner a texture's tops
and walls shaded alike. Now a sky and ground light and a key light above and left of the eye. A grid texture's
contrast in the Solid view went from 3.9 to about 15 (`textures.spec.ts`, "a texture shows in the Solid view, without
edges", which fails on the old lights). Face Texture is dimmed on a ball, cone or freeform face, with its reason
(`ux.spec.ts`).

## 0.10 Phase 5: a knob cap or guard fits itself to a switch, 2026-12-08

Fit to a switch: click the end of an imported switch's lever. The engine (`switch_fit`) takes the facets of the end
facing much the same way together, follows the lever from them to its sides, and measures its size, how far it stands
out and which way it points. It is built from step kinds 0.9.0 has (the shape at the lever, then a Rotate, one Undo).
- `accessories.rs`: a cap on a switch turned 30° touches nothing and holds the lever's top centred in its socket, for a
  flat end and a V-ridged end clicked on a slope.
- `accessories.spec.ts`: a cap and a turned guard fitted in the window, the guard undone in one step. Its click on the
  lever's end uses the published point itself: partAt's 20 px aside ran off a 4 mm box at 800x600 (found in Phase 7).
- On the UPS board's XKB switch every facet of the lever's end gives 3.90 × 3.90 mm, 6.32 mm out, sliding along X.

## 0.10 Phase 6: a switch cap and guard for the Atlas Box, 2026-12-08

The user's own file, `Atlas Box.scad3`, with a backup beside it (`Atlas Box (before switch cover).scad3`); no change to
the app. Added with the installed 0.9.0 engine, so 0.9.0 opens and edits it:
- **Measured:** the board sits on hex standoffs over the floor holes, at (−52.4, −199, −69) from where it was drawn.
  The front wall already has a 13 × 7.25 mm switch window with ON and OFF beside it, so no cut was needed. The
  lever: 3.9 × 3.9 mm at x 0.91, z 24.94, its end 2.0 mm inside the wall's outer face, sliding 2.0 mm along −X.
- **Switch cap:** a Knob cap, 9 × 6.2 × 8 mm, socket 3.5 mm deep with 0.15 mm clearance, three ridges, turned to face
  out of the wall. 6.2 mm, not the 7 a generic fit gives, because 7 would bind in the 7.25 mm window. Clear of the
  window by 0.40 to 1.10 mm, and 2.5 mm proud of the wall (3.1 with its ridges), 0.5 mm past the guard.
- **Switch guard:** a 2 mm frame, opening 11.6 × 6.8 mm (0.3 mm round the cap at both ends of its travel), no tabs:
  glued. Sideways tabs would cover the labels; upright ones need two holes drilled.
- **Checked:** no common volume between either part and the Box, the board, the other bodies or each other, at both
  ends of the travel. Every existing body's volume, box, faces and fingerprints are the same as the backup's; Hexagon
  stays hidden. 0.9.0's rebuild from the recipe gives the same 111 diagnostics as the record and the same old bodies.

## 0.10 Phase 7: the new look, 2026-12-08

- **Tokens:** blue accent and cool greys in both themes; white on the accent 5.2:1 (light) and 4.65:1 (dark); the
  faintest text at least 4.5:1 on every surface, the view's gradient included. The rail and inspector are rounded
  cards beside the view (not over it, so framing, anchors and clicks are as before), over a gradient backdrop.
- **Selection** is blue, and a tint over a chosen face; amber marks a part that is itself blue (`display.test.ts`,
  `appearance.spec.ts`, swapped round). Every amber in the view comes from `SELECTION_COLOUR`.
- **Shape icons, not pictures** (the user's change, 2026-12-08): every gallery tile draws an SVG icon made from the
  shape's geometry (`shapeIcons.ts`: profiles stood up or turned, seen from the front right, back faces left out, far
  faces first, lines only at outlines and bends sharper than 25°). Fills come from the tile's colour (`--icon-lit`,
  `--icon-shadow`), so the chosen tile's icon is blue and a lit face is the lighter one in both themes. The rendered
  PNGs and their probe are gone. `shapeIcons.test.ts`: every icon has faces and lines and a finite box, and a box's
  top is its lightest face; the gallery's kinds are typed to the icons', so a shape without one does not compile.
  Looked at in both themes at 56 px. First done as 192 px renders (`d9be333`), which this replaces.
- **Windows:** the rail sizes to its tools and fits with room to spare: 69 px below it at 1024x700 and 11 px at
  800x600, with a thinner margin on windows up to 780 px high (`rail.spec.ts`). Layout, colour and view specs: 102 of 103 at 1600x1000 (my Phase 5 test read the tile's removed
  `title`; now its text), 49 of 49 at 1024x700, 48 of 49 at 800x600 (the click above); both fixed and rerun.
- **README pictures** retaken (`readme-shots.spec.ts`, 11 of 11, looked at).

## 0.10 Phase 8: docs, the gate, old projects, 2026-12-08

- **Gate** on the Phase 7 tree: `cargo fmt --check`, clippy `-D warnings`, `cargo test`, `npm run engine`,
  `npm run build`; after the icons, typecheck and vitest (167 of 167).
- **Old projects against 0.9.0** (`scripts/oracle.mjs`, this branch's `scad` against a record made with 0.9.0): the 15
  Desktop projects, with `Atlas Box.scad3` recorded again with 0.9.0 after Phase 6 changed it, and its backup: 16 of
  16 pass (open, rebuild, undo, save).
- **Version 0.10.0** (`bc026cd`): `app/package.json` and its lock, the three engine crates, the changelog and the
  AppStream release list, dated 2026-12-08.
- **Full window suite** on `bc026cd`: 262 of 262 at 1600 x 1000 and at 1024 x 700; 261 of 262 at 800 x 600. The one
  failure was the test, not the magnets: far out in an 800 x 600 window the part is a few pixels across, and the
  click meant to choose it landed on an edge, so no move arrows showed. `be43927` chooses the part before zooming;
  `snapping.spec.ts` then passed 9 of 9 at all three sizes.
- **`release.yml` dry run**: 48098478236 on `bc026cd` was cancelled after its Windows upgrade drill sat for 44 minutes
  (the whole Windows job took 30 minutes for 0.9.0; nothing in packaging changed, and GitHub kept no log).
  48114206888 on `be43927` passed: every job green, the Windows drill included. No tag or release was made.

## 0.12.0 architectural shapes

- Run the Rust integration test `ornaments` for the six solids, closed edges, frame opening and photo fit,
  both corner styles in all four positions, pillar heights, complete molding repeats, History changes,
  recipe rebuild, and STEP, STL, OBJ and 3MF export.
- Run `ornaments.spec.ts` in the desktop suite for the gallery, inch presets, saved corner profiles and edits.
  Check the 800 × 600 layout too.
- From `app`, use `SHOTS=/tmp/architecture npx playwright test -c tests/probes/readme-shots.config.mts -g architecture`
  for a gallery shot and four views of each part. Check the continuity of the frame's inner trim and the
  unobstructed pocket, the flat backs of the appliqués, the ends of the strip and the two different feet.

## UX overhaul, phase 4: previews and one way to finish

- Run `previews.spec.ts` at 1600 x 1000, 1024 x 700 and 800 x 600: a new shape, a History edit and a construction plane
  show before they are made; Enter, a click on empty space or another tool makes what is shown; Escape doesn't; and a
  tool showing an error is never applied by itself.
- A thread takes seconds to build: check that typing in its panel after a quick tool doesn't start one at every key
  (`matching-part.spec.ts`; the wait before a preview is each tool's own).
- By eye, in light and dark: the preview bar under the model, and the first shape in an empty project.

## UX overhaul, phase 5: Stack and Align that suggest the fit

- Run `fits.spec.ts`, `stack.spec.ts`, `align.spec.ts`, `tools.spec.ts` and `connect.spec.ts` at the three sizes: Stack
  opens on the best fit, Next fit steps through the rest, a joint chosen there is one Undo with the placement and two
  steps in History, and choosing none leaves both parts uncut.
- `clicks.spec.ts`: a stack with a joint takes 5 actions, and joining two touching parts 4.
- Suggesting a fit measures only the faces beside a contact. On the largest project here (Atlas Box (Copy), 94 MB) it
  went from 25 s to 0.4 s; time it again after any change to `round_fits` or `contact_faces` in `connect.rs`.
- A joint that can't go where the parts meet says why, and Place stays off until another is chosen.
- By eye, in light and dark: the suggestion and the joints in Stack, and the smallest move in Align.

## UX overhaul, phase 6: lids, caps, bases and plugs

- `engine/scad/tests/fitted.rs`: each kind has its clearance all round and overlaps nothing, follows its part when that
  changes size, is edited from History, and refuses a face or a depth it can't fit with the reason.
- `fitted.spec.ts` at the three sizes: the face clicked decides what is offered first (rim: Lid, flat top: Cap,
  underside: Base, hole or pocket: Plug). `clicks.spec.ts`: a lid takes 3 actions.
- Zoom out until a rim is under 11 px wide: its middle must still select the rim, not the edge beside it. Run
  `features.spec.ts`, `measure.spec.ts` and `body-operations.spec.ts` after any change to `edgeOver` in `Viewport.tsx`.
- By eye, in light and dark: a lid and a cap in place, and pulled apart.

## UX overhaul, phase 7: fewer clicks

- `quick.spec.ts` at the three sizes: S, A, J, M and R open their tools with parts chosen, Shift+R repeats the last tool,
  and none acts while typing; search finds Join for "glue" and Shell for "hollow", and leads with the tools used last; a
  shape is made by clicking its picture, typing a size and pressing Enter; an open box's rim leads the bar with Lid.
- `controls.test.ts` and `commands.test.ts`: no two commands share a default key, and a key someone set wins over it.
- The rail is wider above 1,400 px, which moves everything in the view: run every `@viewport` spec after changing it.
- By eye at the three sizes: names in the rail and on the bar only where they fit, a shape's sizes in sight under the
  pictures, and search as a list with its icons.

## UX overhaul, phase 8: speed

0.12.1 and this build in turn on the same laptop, 2026-12-25, without a graphics card and with other work running on it:
compare the columns, not the figures with other sections.

| What | 0.12.1 | Now | Goal |
|---|---|---|---|
| Delete question appears, Addi Keychain / Atlas Box (Copy) | 24 s / about 8 s | 1 ms / 187 ms | 0.3 s: met |
| Undo past the kept states, 3,000 moves of the UPS board, p50 | 271 ms | 105–136 ms | 150 ms: met |
| Pointing at the UPS board, p50 / p95 / worst | 2.1 / 13 / 20 ms | 0.2 / 2.5 / 12–19 ms | 16 ms a frame: met but for the first look |
| Opening the UPS Atlas copy in the window | 2.3 s | 1.6–1.8 s | none set |
| Measuring and meshing all 56 parts of 12 projects | 8.4 s | 4.2 s | none set |
| Save, nothing changed, 309 MB project, engine | not run | 1.0 s | none set |
| Turning the view, p50 | 17–33 ms | 17–33 ms | not measurable here (below) |

- **Delete.** `delete_users` says who uses what goes, without a rebuild; `delete_choice` then works out one choice at a
  time while the question is open. `delete_dependents.rs` holds the quick answer to the full one for every case, and
  `delete.spec.ts` that the question is up before its choices are. Cancelling leaves at most one choice being worked out.
- **Undo.** The window is sent only the steps that read differently (`steps_after`), steps are read in place instead of
  copied, a moved part is recognised once instead of at every Undo, and walks over the whole history are skipped when
  nothing failed or ran. Debug builds compare each shortcut with the full work, so every engine test checks them.
- **Pointing.** A ray tests only the faces and edges whose boxes it meets (`pickByRuns`; the same hits as testing all of
  them, `geometry.test.ts`). The boxes are made on the first ray after the model changes, which is the worst case above.
- **Drawing a part.** Its volume and its faces' areas are measured on every core (`each_at_once`). All 56 parts of the
  Desktop projects under 100 MB give the same volumes, areas, centres and meshes to the last digit.
- **Turning the view.** The app's own work is under 3 ms a frame on the board; the rest is drawing, done in software here.
  **Open:** time it on a machine with a graphics card.
- `app/tests/probes/perf.spec.ts` times all of this in the window (`PERF_PROJECT`, `PERF_OUT`).

## UX overhaul, phase 9: finish

- `empty.spec.ts`: in an empty project, a first shape too big for the view is framed as it is made, and one that fits
  leaves the view alone. With a part in the project the view never moves by itself.
- In the rail, a name too long for one line takes two ("Stack & Place"). By eye, in a window 1,400 px wide or more.
- `accessories.spec.ts`: while the lever's end is picked for a knob cap or guard, the shape's preview stands aside; it had
  covered the lever since phase 4. Phase 7's window run left out 14 of the 38 spec files, so nothing caught it until now.
  After a change to previews or to picking, run every spec file once at the default size.
- README pictures: `SHOTS=<folder> npx playwright test -c tests/probes/readme-shots.config.mts`, then look at every one
  before copying it to `docs/shots`.

## Drawer Organizer

- `organizer.rs`: each kind of part has the size, place and volume typed, and is one closed solid with every option on. A
  Gridfinity foot seats in the baseplate's pocket and in another bin's lip without sharing volume with either, and pushed
  0.1 mm further in any way it does. Baseplate pieces fit the bed and add up to the drawer. A bin with a hole drilled in it
  stays that part while others are moved, added, renamed and deleted. `clipboard.rs`: one bin copied out of an organizer
  has an organizer of its own, holding only that bin.
- Pockets are cut without a boolean (`occt::sink_pockets`): a 7 × 9 cell baseplate in 0.25 s instead of 10 s in a debug
  build. It trusts its caller that a pocket opens only through a flat face and touches nothing else, so a new kind of
  pocket needs a test that its part is valid, closed and of the right volume.
- `organizer.test.ts`: everything in the catalogue makes a part without problems in drawers 20, 50 and 90 mm high, in both
  systems; finding room, catching on neighbours, resizing, growing, filling with a grid, and switching systems there and back.
- `organizer.spec.ts`: a drawer typed in, filled, dragged, put right, made, opened from History and undone.
- **Open:** print a battery holder and a Gridfinity bin with its baseplate. The pockets' 0.6 mm and the lip cut off at
  0.6 mm thick are from others' designs, not from a print.
