import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

export type VaultResult = { ok: true } | { ok: false; error: string }

/** Where Simple Vault is installed: a folder on PATH (so that one can be chosen), then the usual places. */
function findVault(): string | null {
  const exe = process.platform === 'win32' ? 'simple-vault.exe' : 'simple-vault'
  const local = process.env.LOCALAPPDATA ?? ''
  const usual =
    process.platform === 'win32'
      ? [path.join(local, 'Simple Vault', exe), path.join(local, 'Programs', 'Simple Vault', exe), path.join(process.env.ProgramFiles ?? '', 'Simple Vault', exe)]
      : process.platform === 'darwin'
        ? ['/Applications/Simple Vault.app/Contents/MacOS/simple-vault']
        : ['/usr/bin/simple-vault', '/usr/local/bin/simple-vault', path.join(process.env.HOME ?? '', '.local/bin/simple-vault')]
  const onPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe))
  return [...onPath, ...usual].find((p) => existsSync(p)) ?? null
}

/**
 * This app's environment without what belongs to its own AppImage: Simple Vault would take the
 * AppImage for its own, and the AppImage's libraries could break Simple Vault's.
 */
export function vaultEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const appdir = env.APPDIR
  const drop = new Set(['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'LD_LIBRARY_PATH', 'LD_PRELOAD'])
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => !drop.has(k) && !(appdir && v?.includes(appdir))))
}

/**
 * Hands a saved file to Simple Vault, which adds it to a vault (unlocking it first if need be).
 * A running Simple Vault takes it over; otherwise one starts. The file here is left as it is.
 */
export function sendToVault(file: string): VaultResult {
  const vault = findVault()
  if (!vault) return { ok: false, error: 'Simple Vault is not installed. Get it from github.com/fleetwoodjohnr/simple-vault/releases, or put it on your PATH.' }
  const child = spawn(vault, ['--to-vault', file], { detached: true, stdio: 'ignore', env: vaultEnv() })
  child.on('error', () => {})
  child.unref()
  return { ok: true }
}
