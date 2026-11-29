#!/usr/bin/env node
// Check a published package against its signed manifest before a drill runs it.
//   node scripts/release/verify.mjs <package>   (SHA256SUMS and SHA256SUMS.sig beside it)
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { verifiedChecksum } from '../../app/src/main/updates.ts'

const [path] = process.argv.slice(2)
if (!path) {
  console.error('usage: verify.mjs <package>')
  process.exit(2)
}
const beside = (name) => readFileSync(join(dirname(path), name))
const key = Buffer.from(readFileSync(new URL('../../data/update_key.pub', import.meta.url), 'utf8').trim(), 'base64')
const expected = verifiedChecksum(beside('SHA256SUMS'), beside('SHA256SUMS.sig'), key, basename(path))
if (createHash('sha256').update(readFileSync(path)).digest('hex') !== expected) {
  console.error(`The checksum for ${basename(path)} does not match the signed manifest.`)
  process.exit(1)
}
console.log(`Verified ${basename(path)}`)
