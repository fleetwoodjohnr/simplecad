# Requirements, acceptance and results

State is one of **open**, **partial**, **done**. A requirement is **done** only after the test named for it has
run and passed; the test is named here when it does. Section numbers are the 0.7.0 brief's.

## Requirements

| § | Requirement | At 0.6.0 | State |
|---|---|---|---|
| 3 | One codebase, clean structure, one version source | a Python app beside the Electron app; a second version number at 0.4.4 | partial: `App.tsx` split and the final audit remain |
| 4 | Copy, cut, paste, duplicate | missing | open |
| 5 | Stack and Align as 0.2.0 | target-face dropdown; no line-up Align | open |
| 6 | One simple Connect tool, auto X-ray, editing, validation | three separate tools | open |
| 7 | Contextual panels sized to content | fixed width, leftover height caps | open |
| 8 | Edit, replace and remove face textures | parameters editable only | open |
| 9 | No history limit | 100 edits per session | open |
| 10 | Threads on shelled cylinders | reported broken | open |
| 11 | Hole placement | planar faces only | open |
| 12 | Move and edit existing holes | position and face fixed | open |
| 13 | Custom keyboard and mouse controls | missing | open |
| 14 | Empty new project | opens with a box | open |
| 15 | Snapping and measurement | partial | open |
| 16 | Object colour | stored, never shown or edited | open |
| 17 | X-ray and wireframe, per object and project | missing | open |
| 18 | Reliable, atomic deletion | reported inconsistent | open |
| 19 | Simpler workflows | | open |
| 20 | Real parametric features, shared infrastructure | | open |
| 21 | Performance, measured | | open |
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
| Clean checkout build | builds from canonical source | | open |
| Copy/paste complex objects | independent, geometry and appearance kept | | open |
| Stack onto an object | contact faces determined or picked in the view | | open |
| Align several objects | 0.2.0-style flow | | open |
| Activate Connect | participants go X-ray | | open |
| Preview a connector | placement and receiving geometry visible | | open |
| Confirm a connector | valid matching geometry | | open |
| Cancel a connector | geometry and view settings unchanged | | open |
| Edit a connector | features regenerate | | open |
| Several connectors | placement and spacing correct | | open |
| Resize panels | nothing clipped or wasted | | open |
| Edit / remove a texture | updates / face restored | | open |
| Thousands of operations | no history limit | | open |
| Thread a shelled cylinder | internal and external valid | | open |
| Hole on a circular face | defaults to its centre | | open |
| Move a hole; move several | regenerates; spacing kept | | open |
| Custom shortcuts and mouse | work and persist | | open |
| New project | empty | | open |
| Measure hole centre to hole centre | exact, snapped | | open |
| Object colours | independent, persist | | open |
| X-ray one object | others unchanged | | open |
| Global wireframe | individual settings kept | | open |
| Delete complex objects | no input or state errors | | open |
| Undo / redo | geometry and state consistent | | open |
| Older project | opens and works | `scripts/oracle.mjs` | open |
| Packaged app | same behaviour as development | `SCAD_PACKAGED` Playwright run | open |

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
| Compatibility record, 15 Desktop projects | recorded with no errors (`~/project/simple-cad-archive/oracle-0.6.0`) |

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
