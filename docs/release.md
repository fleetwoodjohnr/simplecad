# Cutting a release

## One-time setup

1. **The signing key** already exists (an Ed25519 pair):
   - the public key is in `data/update_key.pub` (committed): the 32 raw bytes, base64. Installed copies trust only
     this key, and a test pins it
   - the private key is in `~/.config/simplecad-release/update_signing_key.pem`
     (mode 600, never committed)

   Add that file's whole contents as a repository secret named
   `UPDATE_SIGNING_KEY` (GitHub → Settings → Secrets and variables → Actions),
   then **back the file up somewhere safe**:
   - Losing it means copies already installed can no longer verify updates. A
     new key would need a release that people install by hand.
   - Leaking it means someone else could sign an update. Replace it at once,
     and ship the new public key in a hand-installed release.
2. Nothing else. The workflows use only the built-in `GITHUB_TOKEN`.

## Each release

1. `app/package.json` is the version's source. Set it there and in `app/package-lock.json`,
   then the Rust workspace version and lockfile in `engine/` (`npm test` fails until they all agree). Then:
   - add a `## <version>` section to `CHANGELOG.md`; it becomes the release
     notes and what the in-app updater shows
   - add a `<release>` line to
     `packaging/io.github.fleetwoodjohnr.SimpleCAD.metainfo.xml`
2. Prove the release pipeline on the branch first, without tagging:
   `gh workflow run release.yml --ref <branch>` (or Actions → Release → Run
   workflow). It builds and tests the desktop, verifies the installers,
   and stores the signed assets as an Actions artifact for this commit.
3. Merge to `main`, push it, and wait for CI to pass.
4. Tag that commit with an **annotated** tag and push the tag:
   ```sh
   git tag -a v0.5.0 -m "SimpleCAD 0.5.0" && git push origin v0.5.0
   ```
5. `release.yml` then:
   1. **preflight**: refuses a lightweight tag, a tag that differs from
      the version in `app/package.json`, a commit outside `main`, or a missing CHANGELOG
      section
   2. runs CI (`ci.yml`): dependency audits, then the Rust and Electron suites, including
      the packaged desktop tests on Linux, Windows, and both macOS architectures
   3. builds on Linux (AppImage, .deb, .rpm, Flatpak tarball), Windows
      (installer) and macOS (arm64 and x86_64 DMGs); appimagetool and nfpm are
      pinned and checksum-checked
   4. **installs and runs every package**:
      - the AppImage, on Ubuntu 22.04 and Fedora 44
      - the .deb on Ubuntu 22.04 and 24.04
      - the .rpm on Fedora 44, with the desktop entry and AppStream validated
      - each Linux package also opens its real window under Xvfb for 30 s
        (`scripts/window_smoke.sh`); `--self-test` is headless and cannot
        catch a build whose window fails to start
      - the Windows installer and macOS DMGs through installation, upgrade,
        file association, and rollback checks
   5. checks the exact file list, writes and signs `SHA256SUMS` (failing if the
      secret doesn't match the key built into the app), and runs
      `sha256sum -c`
   6. refuses to touch an existing release, then uploads everything to a
      **draft** with the CHANGELOG notes
6. Verify the draft belongs to the tagged commit and download and verify its
   signed assets before publishing it as latest. Check that the stable
   updater offers the published installers.

## Building locally (Linux)

```sh
# Set OCCT_DIR and GEOS_DIR to the native library installations first.
(cd app && npm ci && npm run dist)
export SIMPLECAD_BUNDLE="$PWD/app/release/linux-unpacked"
export SIMPLECAD_VERSION="$(node -p "require('./app/package.json').version")"
node packaging/build.mjs appimage deb rpm flatpak-tarball
```

## Packaging files

- `packaging/build.mjs` wraps the unpacked app; installers go to `dist/release/`, named as every installed updater
  expects (`SimpleCAD-<version>-<os>-<arch>.<ext>`, with `SHA256SUMS` and `SHA256SUMS.sig`). Do not rename them.
- `packaging/icons/` holds the rendered PNG, ICO and ICNS files; the source drawing is `app/resources/icon.svg`.
- `scripts/release/` signs a release, verifies a published package and prints release notes.

## Known limits

- **Signing**: macOS builds are not notarised, and Windows builds are not
  Authenticode-signed; both need paid certificates. Users see Gatekeeper
  (System Settings → Privacy & Security → "Open Anyway" the first time) and
  SmartScreen ("More info → Run anyway") respectively.
