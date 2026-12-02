#!/usr/bin/env node
// Print one version's CHANGELOG.md section: the GitHub release notes, which the in-app updater also shows.
//   node scripts/release/notes.mjs 0.7.0 > notes.md
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** The body under `## <version>` (with an optional date), up to the next `## `. */
export function section(text, version) {
  const heading = new RegExp(`^## \\[?v?${version.replaceAll('.', '\\.')}\\]?(?:\\s.*)?$`, 'm').exec(text)
  if (!heading) return ''
  const rest = text.slice(heading.index + heading[0].length)
  const next = /^## .*$/m.exec(rest)
  let body = rest.slice(0, next?.index ?? rest.length).trim()
  // A version tagged but never released had no notes anyone saw: carry them into the next release's.
  if (next?.[0].includes('not released')) {
    body += `\n\n${next[0]}\n\n${section(text, next[0].slice(3).split(/\s/)[0])}`
  }
  return body
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const version = process.argv[2]?.replace(/^v/, '')
  const body = version && section(readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'), version)
  if (!body) {
    console.error(`CHANGELOG.md has no notes for ${version ?? '(no version given)'}`)
    process.exit(1)
  }
  console.log(body)
}
