# Architecture

SimpleCAD is one application: an Electron desktop (`app/`) over a Rust geometry engine (`engine/`) that calls
OCCT 8.0.1.

```
app/src/renderer   React window: the 3D view (three.js), tools and panels, state
      │  MessagePort, typed and validated (app/src/shared/engine-protocol.ts)
app/src/engine     Electron utility process: the document, session history, autosave
      │  Node addon (napi)
engine/node        the addon's functions
engine/scad        projects, features, rebuild, history, align, threads, joints, export
engine/occt        the OCCT operations SimpleCAD uses, behind a small C++ shim (cxx)

app/src/main       Electron main process: window, files, recovery, updates, slicer
app/src/preload    the only bridge from the page to the main process
data/              fits, thread tables, printer profile, fastener sizes, the update signing key
packaging/         installers (build.mjs), icons, desktop and AppStream metadata
scripts/           release signing and verification, upgrade drills, the compatibility oracle
```

Dependencies run one way: renderer → engine process → `scad` → `occt`. `scad` has no UI code, so every geometric
operation is tested headless with `cargo test`.

## Processes

- The **engine runs in its own process.** An OCCT segfault cannot be caught, so it must not take the window with
  it. The main process restarts a crashed engine, and the window restores its session from the last checkpoint it
  was sent (`app/src/main/engine-host.ts`, `EngineDocument.restore`).
- The page has no Node access. Requests to the engine are checked by `checkRendererRequest` before they are run.

## Model

- A project is a list of **features** (steps) with parameters, bodies and groups. Bodies are built by replaying
  features (`engine/scad/src/rebuild.rs`). Steps name faces and edges by fingerprint, so a reference survives a
  rebuild that renumbers them.
- Results are cached by a signature of each step and its inputs (`signatures.rs`). See
  [specs/file-format.md](specs/file-format.md).
- Undo and redo within a saved project are **patches** on the document (`document.rs`, `history`). The engine
  process also keeps the states of the current session (`app/src/engine/document.ts`).
- The window receives a body's mesh only when it changed (`app/src/shared/display.ts`); a moved body is sent as a
  placement of a mesh already held (`app/src/engine/placement.ts`).
- The window works with positions of bodies, faces and edges in what is shown; the engine process turns them into
  body names and per-body indices.

## Native libraries

`engine/occt/build-occt.sh` and `build-geos.sh` build pinned OCCT and GEOS. `OCCT_DIR` and `GEOS_DIR` point the
build at them, and `npm run dist` copies the shared libraries beside the addon. Never load a system OpenCASCADE
alongside them: two copies of OCCT's memory manager in one process is an ABI hazard.

## History of the code

Up to 0.4.4, SimpleCAD was a Python and Qt application. Comments that cite `legacy-python:<path>` refer to a file
at that Git tag, where the behaviour being matched is defined. The engine's reference fixtures
(`engine/scad/tests/data`, `tests/corpus`) were generated there; regenerate them from a worktree of the tag.
