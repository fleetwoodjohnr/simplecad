#!/usr/bin/env node
// Every size of the app icon, from app/resources/icon.svg: the PNGs Linux installs, the Windows .ico and the macOS .icns.
//   node packaging/icons.mjs        (needs ImageMagick 7, as `magick`)
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const svg = join(root, 'app', 'resources', 'icon.svg')
const png = (size) => join(root, 'packaging', 'icons', `simplecad-${size}.png`)
const magick = (...args) => execFileSync('magick', args, { stdio: 'inherit' })

magick('-background', 'none', svg, '-strip', '-depth', '8', `PNG32:${png(1024)}`)
const sizes = [16, 24, 32, 48, 64, 128, 256, 512]
for (const size of sizes) magick(png(1024), '-filter', 'Lanczos', '-resize', `${size}x${size}`, '-strip', '-depth', '8', `PNG32:${png(size)}`)
magick(...[16, 24, 32, 48, 64, 128, 256].map(png), join(root, 'packaging', 'icons', 'simplecad.ico'))

// ImageMagick writes no .icns. The file is a header and, for each size, a type, a length and the PNG itself.
// (Older types for the small sizes, icp4 to icp6, are left out: some macOS versions misread a PNG in them.)
const types = [['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]]
const entry = (type, data) => {
  const head = Buffer.alloc(8)
  head.write(type, 0, 'latin1')
  head.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([head, data])
}
const body = Buffer.concat(types.map(([type, size]) => entry(type, readFileSync(png(size)))))
writeFileSync(join(root, 'packaging', 'icons', 'simplecad.icns'), entry('icns', body))
