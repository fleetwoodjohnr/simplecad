import { afterAll, describe, expect, it } from 'vitest'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendToVault, vaultEnv } from '../../../src/main/vault'

const dir = mkdtempSync(path.join(tmpdir(), 'vault-send-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe.skipIf(process.platform === 'win32')('sending a file to Simple Vault', () => {
  it('starts the program found on PATH with --to-vault and the file, without our AppImage', async () => {
    const log = path.join(dir, 'log')
    const fake = path.join(dir, 'simple-vault')
    writeFileSync(fake, `#!/bin/sh\nprintf '%s|%s|%s|%s' "$#" "$1" "$2" "$APPIMAGE" > '${log}'\n`)
    chmodSync(fake, 0o755)
    const saved = { PATH: process.env.PATH, APPIMAGE: process.env.APPIMAGE }
    process.env.PATH = dir
    process.env.APPIMAGE = '/home/me/This-App.AppImage'
    try {
      expect(sendToVault('/home/me/Bracket.scad3')).toEqual({ ok: true })
    } finally {
      process.env.PATH = saved.PATH
      if (saved.APPIMAGE === undefined) delete process.env.APPIMAGE
      else process.env.APPIMAGE = saved.APPIMAGE
    }
    // The shell makes the file before it writes to it.
    for (let i = 0; i < 100 && !(existsSync(log) && readFileSync(log, 'utf8')); i++) await new Promise((r) => setTimeout(r, 20))
    expect(readFileSync(log, 'utf8')).toBe('2|--to-vault|/home/me/Bracket.scad3|')
  })

  it("leaves out this app's AppImage and anything pointing into it", () => {
    const env = vaultEnv({ HOME: '/home/me', APPDIR: '/tmp/.mount_x', APPIMAGE: '/a.AppImage', LD_LIBRARY_PATH: '/x', GTK_PATH: '/tmp/.mount_x/lib' })
    expect(env).toEqual({ HOME: '/home/me' })
  })
})
