# Requirements, acceptance and results

State is one of **open**, **partial**, **done**. A requirement is **done** only after the test named for it has
run and passed; the test is named here when it does. Section numbers are the 0.7.0 brief's.

## Requirements

| § | Requirement | At 0.6.0 | State |
|---|---|---|---|
| 3 | One codebase, clean structure, one version source | Python app beside Electron app; `pyproject.toml` at 0.4.4 | open |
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
| Repository structure | one application codebase | | open |
| Remove version folders | no active functionality lost | | open |
| Source references | none to removed paths | | open |
| Versions | synchronized | | open |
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

Baseline results are recorded below as each run finishes.
