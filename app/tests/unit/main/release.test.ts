// What a release depends on: one version everywhere, notes for it, signatures installed apps accept, and no
// reference left to a path that was removed.
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, test } from 'vitest'
import { verifiedChecksum } from '../../../src/main/updates'

const root = path.resolve(import.meta.dirname, '../../../..')
// A Windows checkout has CRLF line endings.
const read = (file: string) => readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n')
const version: string = JSON.parse(read('app/package.json')).version
const script = (file: string) => import(pathToFileURL(path.join(root, file)).href)

describe('version', () => {
  test('app/package.json is the one source, and every other copy matches it', () => {
    const lock = JSON.parse(read('app/package-lock.json'))
    expect([lock.version, lock.packages[''].version]).toEqual([version, version])
    expect(read('engine/Cargo.toml')).toContain(`version = "${version}"`)
    for (const crate of ['occt', 'scad', 'scad_engine']) {
      expect(read('engine/Cargo.lock')).toContain(`name = "${crate}"\nversion = "${version}"`)
    }
    expect(/<release version="([^"]+)"/.exec(read('packaging/io.github.fleetwoodjohnr.SimpleCAD.metainfo.xml'))?.[1])
      .toBe(version)
  })

  test('has release notes, which are also what the updater shows', async () => {
    const { section } = await script('scripts/release/notes.mjs')
    const notes = section(read('CHANGELOG.md'), version)
    expect(notes.length).toBeGreaterThan(200)
    expect(notes.startsWith('## ')).toBe(false)
  })

  test('notes carry a version that was tagged but never released', async () => {
    const { section } = await script('scripts/release/notes.mjs')
    const text = '## 1.1 (today)\n\nFix.\n\n## 1.0 (today, not released)\n\nBig.\n\n## 0.9\n\nOld.\n'
    expect(section(text, '1.1')).toBe('Fix.\n\n## 1.0 (today, not released)\n\nBig.')
    expect(section(text, '0.9')).toBe('Old.')
  })
})

describe('release files', () => {
  test('what sign.mjs signs is what an installed app verifies, and a wrong key writes nothing', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'scad-sign-'))
    const keys = mkdtempSync(path.join(tmpdir(), 'scad-key-'))
    try {
      const pair = generateKeyPairSync('ed25519')
      const raw = pair.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
      const publicFile = path.join(keys, 'key.pub')
      writeFileSync(publicFile, raw.toString('base64'))
      writeFileSync(path.join(folder, 'SimpleCAD-1.0.0-linux-x86_64.rpm'), 'app')
      const sign = (...args: string[]) => execFileSync(process.execPath,
        [path.join(root, 'scripts/release/sign.mjs'), folder, ...args],
        { env: { ...process.env, UPDATE_SIGNING_KEY: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() },
          stdio: 'pipe' })
      // The shipped key is not this one.
      expect(() => sign()).toThrow()
      expect(() => readFileSync(path.join(folder, 'SHA256SUMS'))).toThrow()
      sign(publicFile)
      expect(verifiedChecksum(readFileSync(path.join(folder, 'SHA256SUMS')),
        readFileSync(path.join(folder, 'SHA256SUMS.sig')), raw, 'SimpleCAD-1.0.0-linux-x86_64.rpm'))
        .toMatch(/^[0-9a-f]{64}$/)
    } finally {
      rmSync(folder, { recursive: true, force: true })
      rmSync(keys, { recursive: true, force: true })
    }
  })

  test('the update key every installed version trusts has not changed', () => {
    expect(read('data/update_key.pub').trim()).toBe('856dB7vKJVefOX/KLa+kgDwT+/A/qN17rqH0x2Tm9JY=')
  })

  test('a disk image is retried only while the device is busy', async () => {
    const { retryBusy } = await script('packaging/build.mjs')
    for (const [message, attempts] of [['Resource busy', 3], ['Operation not permitted', 1]] as const) {
      let calls = 0
      await expect(retryBusy(() => { calls++; throw Object.assign(new Error(message), { stderr: message }) },
        async () => {})).rejects.toThrow(message)
      expect(calls).toBe(attempts)
    }
  })
})

test('no tracked file points at a removed path', () => {
  // `legacy-python:<path>` names a file at that tag, which is how history is referred to.
  const removed = /(?<!legacy-python:)\b(simplecad\/(core|kernel|ui|sketch|data|assets|update_key)\b|requirements(-[a-z]+)?\.txt|pyproject\.toml|packaging\/build\.py|scripts\/[a-z0-9_]+\.py)/
  const skip = /^(CHANGELOG\.md$|docs\/shots\/|app\/tests\/unit\/main\/release\.test\.ts$)|\.(png|ico|icns|brep|scad3|step|stl|3mf|glb|ttf|json\.gz)$|^engine\/scad\/tests\/(data|corpus)\//
  const found = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter((file) => file && !skip.test(file))
    .flatMap((file) => {
      let text: string
      try { text = read(file) } catch { return [] } // deleted but not yet committed
      return text.split('\n').flatMap((line, i) => removed.test(line) ? [`${file}:${i + 1}`] : [])
    })
  expect(found).toEqual([])
})
