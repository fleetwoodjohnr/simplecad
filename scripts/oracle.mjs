#!/usr/bin/env node
// Do old projects still open, rebuild, undo and save as they did? Records every stage with one `scad` binary,
// then compares a newer one against that record. Projects are only read; saves go to a scratch folder.
//
//   node scripts/oracle.mjs record <scad> <record-dir> <project.scad3>...
//   node scripts/oracle.mjs check  <scad> <record-dir> <project.scad3>...
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const [mode, scad, record, ...projects] = process.argv.slice(2)
if (!['record', 'check'].includes(mode) || !projects.length) {
  console.error('usage: oracle.mjs record|check <scad> <record-dir> <project.scad3>...')
  process.exit(2)
}
mkdirSync(record, { recursive: true })
const scratch = mkdtempSync(join(tmpdir(), 'scad-oracle-'))
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

function run(...args) {
  try {
    const out = execFileSync(scad, args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'], timeout: 3_600_000 })
    return out.trim() ? JSON.parse(out) : { ok: true }
  } catch (error) {
    // A refusal is a result too: the newer engine must refuse the same way.
    return { error: String(error.stderr || error.message).trim().split('\n').pop() }
  }
}

/** Numbers to 9 significant figures (OCCT's last bits move between runs), and object keys sorted: some reports are
 * built from hash maps, whose order differs from run to run. */
const rounded = (value) => JSON.stringify(value, (_, v) => {
  if (typeof v === 'number' && !Number.isInteger(v)) return Number(v.toPrecision(9))
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v
  return Object.fromEntries(Object.entries(v).sort(([x], [y]) => x < y ? -1 : x > y ? 1 : 0))
})

function stages(path) {
  const saved = join(scratch, 'saved.scad3')
  rmSync(saved, { force: true })
  const result = {
    loaded: run('dump', path),
    cached: run('rebuild', path),
    recipe: run('rebuild', path, '--from-recipe'),
    history: run('history', path),
    save: run('save', path, saved)
  }
  result.reopened = result.save.error ? result.save : run('dump', saved)
  delete result.save
  return result
}

let failed = 0
for (const path of projects) {
  // Two projects may share a file name, so the record is keyed by the whole path.
  const file = join(record, `${basename(path, '.scad3')}-${createHash('sha256').update(path).digest('hex').slice(0, 8)}.json`)
  const before = sha(path)
  const now = { path, sha: before, stages: stages(path) }
  if (sha(path) !== before) throw new Error(`${path} changed while it was read`)
  if (mode === 'record') {
    writeFileSync(file, JSON.stringify(now))
    console.log(`recorded ${basename(path)}`)
    continue
  }
  const then = JSON.parse(readFileSync(file, 'utf8'))
  if (then.sha !== before) {
    failed++
    console.log(`STALE ${basename(path)}: the project changed since it was recorded; record it again with the old binary`)
    continue
  }
  const differ = Object.keys(then.stages).filter((key) => rounded(then.stages[key]) !== rounded(now.stages[key]))
  if (differ.length) {
    failed++
    writeFileSync(`${file}.now`, JSON.stringify(now))
    console.log(`FAIL ${basename(path)}: ${differ.join(', ')} differ (see ${file}.now)`)
  } else console.log(`PASS ${basename(path)}`)
}
rmSync(scratch, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
