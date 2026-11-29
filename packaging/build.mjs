#!/usr/bin/env node
// Wrap the unpacked Electron app (`npm run dist` in app/) into SimpleCAD's installers.
//
//   node packaging/build.mjs appimage            Linux AppImage    (needs appimagetool)
//   node packaging/build.mjs deb rpm             Linux packages    (needs nfpm)
//   node packaging/build.mjs windows             Inno Setup installer (needs iscc)
//   node packaging/build.mjs macos               .dmg              (needs hdiutil)
//   node packaging/build.mjs flatpak-tarball     input for the Flatpak manifest
//
// SIMPLECAD_BUNDLE=<folder> packages another unpacked app (on macOS, the .app). SIMPLECAD_VERSION overrides
// app/package.json's version, for upgrade drills. Everything lands in dist/release/, named the way every
// installed updater looks for it: SimpleCAD-<version>-<os>-<arch>.<ext>. See docs/release.md.
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync,
  writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BUILD = join(ROOT, 'build')
const RELEASE = join(ROOT, 'dist', 'release')
const PACKAGING = join(ROOT, 'packaging')
const APP_ID = 'io.github.fleetwoodjohnr.SimpleCAD'
const METAINFO = join(PACKAGING, `${APP_ID}.metainfo.xml`)

const version = () => process.env.SIMPLECAD_VERSION ||
  JSON.parse(readFileSync(join(ROOT, 'app', 'package.json'), 'utf8')).version
const arch = () => ({ x64: 'x86_64', arm64: 'arm64' })[process.arch] ?? process.arch

function bundle() {
  const unpacked = process.platform === 'win32' ? 'win-unpacked' : process.platform === 'darwin' ?
    `mac${process.arch === 'arm64' ? '-arm64' : ''}/SimpleCAD.app` : 'linux-unpacked'
  const folder = process.env.SIMPLECAD_BUNDLE || join(ROOT, 'app', 'release', unpacked)
  if (!existsSync(folder)) throw new Error(`There is no built app at ${folder}. Run "npm run dist" in app/ first.`)
  return folder
}

const run = (command, args, options = {}) => {
  console.log('+', command, ...args)
  return execFileSync(command, args, { stdio: 'inherit', ...options })
}
/** A copy that keeps symlinks as they are (OCCT's versioned libraries, a macOS app's frameworks). */
const copy = (from, to) => cpSync(from, to, { recursive: true, verbatimSymlinks: true })
const fresh = (folder) => {
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  return folder
}
const output = (suffix) => {
  mkdirSync(RELEASE, { recursive: true })
  return join(RELEASE, `SimpleCAD-${version()}-${suffix}`)
}
const desktopEntry = (executable) =>
  readFileSync(join(PACKAGING, 'simplecad.desktop'), 'utf8').replaceAll('SIMPLECAD_LAUNCHER', executable)
const icon = (name) => join(PACKAGING, 'icons', name)
const SVG = join(ROOT, 'app', 'resources', 'icon.svg')

function appimage() {
  const appdir = fresh(join(BUILD, 'AppDir'))
  mkdirSync(join(appdir, 'usr', 'lib'), { recursive: true })
  copy(bundle(), join(appdir, 'usr', 'lib', 'simplecad'))
  writeFileSync(join(appdir, 'AppRun'), '#!/bin/sh\nHERE="$(dirname "$(readlink -f "$0")")"\n' +
    'exec "$HERE/usr/lib/simplecad/simplecad" "$@"\n')
  chmodSync(join(appdir, 'AppRun'), 0o755)
  writeFileSync(join(appdir, 'simplecad.desktop'), desktopEntry('simplecad'))
  cpSync(icon('simplecad-256.png'), join(appdir, 'simplecad.png'))
  mkdirSync(join(appdir, 'usr', 'share', 'metainfo'), { recursive: true })
  cpSync(METAINFO, join(appdir, 'usr', 'share', 'metainfo', `${APP_ID}.metainfo.xml`))
  mkdirSync(join(appdir, 'usr', 'share', 'mime', 'packages'), { recursive: true })
  cpSync(join(PACKAGING, 'simplecad-mime.xml'), join(appdir, 'usr', 'share', 'mime', 'packages', 'simplecad-mime.xml'))
  run(process.env.APPIMAGETOOL || 'appimagetool', ['--no-appstream', appdir, output(`linux-${arch()}.AppImage`)],
    { env: { ...process.env, ARCH: process.arch === 'arm64' ? 'aarch64' : 'x86_64' } })
}

// The Electron binary's NEEDED entries (readelf -d), less glibc and the libffmpeg it carries.
const LIBRARIES = {
  // Ubuntu 24.04 renamed these with a t64 suffix and left the old names as virtual packages, which apt may satisfy
  // with the wrong library: for libasound2 it chose liboss4-salsa-asound2, and the app failed to start.
  deb: [...['libglib2.0-0', 'libatk1.0-0', 'libatk-bridge2.0-0', 'libcups2', 'libgtk-3-0', 'libasound2',
    'libatspi2.0-0'].map((name) => `${name}t64 | ${name}`),
  'libnss3', 'libdbus-1-3', 'libcairo2', 'libpango-1.0-0', 'libx11-6', 'libxcomposite1', 'libxdamage1', 'libxext6',
  'libxfixes3', 'libxrandr2', 'libgbm1', 'libexpat1', 'libxcb1', 'libxkbcommon0', 'libudev1', 'libgcc-s1',
  'libfontconfig1'],
  rpm: ['libglib-2.0.so.0', 'libgobject-2.0.so.0', 'libgio-2.0.so.0', 'libnspr4.so', 'libnss3.so', 'libnssutil3.so',
    'libsmime3.so', 'libatk-1.0.so.0', 'libatk-bridge-2.0.so.0', 'libcups.so.2', 'libdbus-1.so.3', 'libcairo.so.2',
    'libgtk-3.so.0', 'libpango-1.0.so.0', 'libX11.so.6', 'libXcomposite.so.1', 'libXdamage.so.1', 'libXext.so.6',
    'libXfixes.so.3', 'libXrandr.so.2', 'libgbm.so.1', 'libexpat.so.1', 'libxcb.so.1', 'libxkbcommon.so.0',
    'libudev.so.1', 'libasound.so.2', 'libatspi.so.0', 'libgcc_s.so.1', 'libfontconfig.so.1']
    .map((so) => `${so}()(64bit)`)
}

/** A .deb or .rpm through nfpm, installing under /opt/simplecad. */
function linuxPackage(kind) {
  const stage = fresh(join(BUILD, `pkg-${kind}`))
  const app = join(stage, 'simplecad')
  copy(bundle(), app)
  // Where unprivileged user namespaces are off (containers, Ubuntu 24.04's AppArmor), Chromium sandboxes through
  // this helper and won't start unless it is setuid root. A tree entry drops the setuid bit, so it is listed alone.
  renameSync(join(app, 'chrome-sandbox'), join(stage, 'chrome-sandbox'))
  // Where the app's updater looks: it tells the updater to hand updates to the system.
  writeFileSync(join(app, 'resources', 'install-kind'), `${kind}\n`)
  writeFileSync(join(stage, 'simplecad.desktop'), desktopEntry('/opt/simplecad/simplecad'))
  const file = (src, dst, extra = '') => `  - src: ${src}\n    dst: ${dst}\n${extra}`
  const config = join(stage, 'nfpm.yaml')
  writeFileSync(config, `name: simplecad
version: ${version()}
arch: ${kind === 'deb' && arch() === 'x86_64' ? 'amd64' : arch()}
maintainer: SimpleCAD <noreply@github.com>
description: Parametric CAD for mechanical design and 3D printing
homepage: https://github.com/fleetwoodjohnr/simplecad
license: Proprietary
depends:
${LIBRARIES[kind].map((name) => `  - "${name}"\n`).join('')}contents:
${file(app, '/opt/simplecad', '    type: tree\n')}${
    file('/opt/simplecad/simplecad', '/usr/bin/simplecad', '    type: symlink\n')}${
    file(join(stage, 'chrome-sandbox'), '/opt/simplecad/chrome-sandbox', '    file_info:\n      mode: 04755\n')}${
    file(join(stage, 'simplecad.desktop'), '/usr/share/applications/simplecad.desktop')}${
    file(SVG, '/usr/share/icons/hicolor/scalable/apps/simplecad.svg')}${
    file(METAINFO, `/usr/share/metainfo/${APP_ID}.metainfo.xml`)}${
    file(join(PACKAGING, 'simplecad-mime.xml'), '/usr/share/mime/packages/simplecad-mime.xml')}${
    [16, 24, 32, 48, 64, 128, 256, 512].map((size) =>
      file(icon(`simplecad-${size}.png`), `/usr/share/icons/hicolor/${size}x${size}/apps/simplecad.png`)).join('')}`)
  run('nfpm', ['package', '--config', config, '--packager', kind, '--target', output(`linux-${arch()}.${kind}`)])
}

function windows() {
  const out = output(`windows-${arch()}-setup.exe`)
  run(process.env.ISCC || 'iscc', [`/DAppVersion=${version()}`, `/DSourceDir=${bundle()}`,
    `/DIconFile=${icon('simplecad.ico')}`, `/DOutputDir=${RELEASE}`,
    `/DOutputName=${out.slice(RELEASE.length + 1, -4)}`, join(PACKAGING, 'simplecad.iss')])
}

/** hdiutil now and then finds the new image's device busy; only that is tried again. */
export async function retryBusy(create, wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000))) {
  for (const delay of [1, 3, undefined]) {
    try {
      return create()
    } catch (error) {
      process.stderr.write(String(error.stderr ?? ''))
      if (delay === undefined || !String(error.stderr).includes('Resource busy')) throw error
      await wait(delay)
    }
  }
}

async function macos() {
  // The app beside a link to /Applications: the usual drag-to-install window.
  const stage = fresh(join(BUILD, 'dmg'))
  copy(bundle(), join(stage, 'SimpleCAD.app'))
  symlinkSync('/Applications', join(stage, 'Applications'))
  const out = output(`macos-${arch()}.dmg`)
  await retryBusy(() => run('hdiutil', ['create', '-volname', 'SimpleCAD', '-srcfolder', stage, '-ov', '-format',
    'UDZO', out], { stdio: ['inherit', 'inherit', 'pipe'], env: { ...process.env, LC_ALL: 'C' } }))
}

/** The unpacked app as a tarball, for the Flatpak manifest to wrap. */
function flatpakTarball() {
  const stage = fresh(join(BUILD, 'flatpak-stage'))
  copy(bundle(), join(stage, 'SimpleCAD'))
  run('tar', ['-czf', join(BUILD, `simplecad-bundle-${arch()}.tar.gz`), '-C', stage, 'SimpleCAD'])
}

const STEPS = { appimage, deb: () => linuxPackage('deb'), rpm: () => linuxPackage('rpm'), windows, macos,
  'flatpak-tarball': flatpakTarball }

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const steps = process.argv.slice(2)
  const unknown = steps.filter((name) => !STEPS[name])
  if (!steps.length || unknown.length) {
    console.error(`usage: node packaging/build.mjs <${Object.keys(STEPS).join('|')}>...`)
    process.exit(2)
  }
  for (const name of steps) await STEPS[name]()
}
