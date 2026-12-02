# SimpleCAD desktop (`app/`) and engine (`engine/`)

You need Node 24, Rust 1.99, cmake, ninja, a C++17 compiler, FreeType and RapidJSON.

Build OCCT 8.0.1 and GEOS 3.13.1 once (about an hour):

```sh
../engine/occt/build-occt.sh ~/.cache/simplecad-occt/8.0.1
../engine/occt/build-geos.sh ~/.cache/simplecad-geos/3.13.1
```

Run it:

```sh
npm ci
npm run engine    # builds the engine addon; OCCT_DIR and GEOS_DIR default to the folders above
npm run dev
```

Test it:

```sh
export OCCT_DIR=$HOME/.cache/simplecad-occt/8.0.1
(cd ../engine && cargo fmt --all --check && cargo clippy --locked --workspace --all-targets -- -D warnings \
  && cargo test --locked --workspace)
npm run typecheck && npm test
npm run e2e:headless    # window tests under Xvfb
```

On a Wayland desktop, keep the window tests off your display:

```sh
npm run build && env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11 GDK_BACKEND=x11 SIMPLECAD_UPDATE_CHECK=0 \
  xvfb-run -a -s "-screen 0 1600x1000x24" npx playwright test
```

`npm run dist` builds an unpacked app with OCCT's libraries beside the addon; set `SCAD_PACKAGED` to its
executable to run the window tests against it. Installers: [../docs/release.md](../docs/release.md).
