#!/usr/bin/env node
// Write SHA256SUMS for a folder of release files and sign it. The Ed25519 private key comes from the
// UPDATE_SIGNING_KEY environment variable (PEM text), never from a file in the repository. The result is checked
// the way an installed SimpleCAD checks it, so a release signed with the wrong key fails here.
//
//   UPDATE_SIGNING_KEY="$(cat key.pem)" node scripts/release/sign.mjs dist/release [public-key-file]
import { createHash, createPrivateKey, sign } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifiedChecksum } from '../../app/src/main/updates.ts'

const [folder, keyFile = new URL('../../data/update_key.pub', import.meta.url)] = process.argv.slice(2)
const secret = process.env.UPDATE_SIGNING_KEY?.trim()
if (!folder || !secret) {
  console.error(folder ? 'UPDATE_SIGNING_KEY is not set; refusing to publish unsigned files.' : 'usage: sign.mjs <folder>')
  process.exit(1)
}
const names = readdirSync(folder)
  .filter((name) => !['SHA256SUMS', 'SHA256SUMS.sig'].includes(name) && statSync(join(folder, name)).isFile())
  .sort()
const sums = Buffer.from(names.map((name) =>
  `${createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')}  ${name}\n`).join(''))
const signature = Buffer.from(`${sign(null, sums, createPrivateKey(secret)).toString('base64')}\n`)
const key = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64')
// Verified before anything is written: each package must be found exactly once under a good signature.
for (const name of names) verifiedChecksum(sums, signature, key, name)
writeFileSync(join(folder, 'SHA256SUMS'), sums)
writeFileSync(join(folder, 'SHA256SUMS.sig'), signature)
process.stdout.write(sums)
console.log(`signed ${names.length} files`)
