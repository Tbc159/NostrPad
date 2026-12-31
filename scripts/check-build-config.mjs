#!/usr/bin/env node
/**
 * After a static build: does the page carry the addresses it was asked for?
 *
 * The addresses come from environment variables, and a build that ignores one
 * (a misspelt name, an export that did not reach the command) looks the same as
 * a good one: the version and the commit are identical. So the published
 * `index.html` is read back, every variable that is set must be in it, and what
 * was left to the default is said.
 */
import { readFileSync } from 'node:fs'

const PAGE = new URL('../apps/web/.output/public/index.html', import.meta.url)
const VARIABLES = {
  NUXT_PUBLIC_SITE_URL: 'siteUrl',
  NUXT_PUBLIC_NSITE_GATEWAY: 'nsiteGateway',
  NUXT_PUBLIC_NSITE_RELAY: 'nsiteRelay',
  NUXT_PUBLIC_MEDIA_MANAGER_URL: 'mediaManagerUrl',
}

const page = readFileSync(PAGE, 'utf8')
let wrong = 0

console.log('\nAddresses in the build:')
for (const [variable, key] of Object.entries(VARIABLES)) {
  const found = page.match(new RegExp(`\\b${key}:("(?:[^"\\\\]|\\\\.)*")`))
  const built = found ? JSON.parse(found[1]) : null
  const asked = process.env[variable]
  const ok = built !== null && (!asked || asked === built)
  if (!ok) wrong++
  const origin = !ok ? `WRONG, asked for ${asked || 'a default'}` : asked ? 'variable' : 'default'
  console.log(`  ${key.padEnd(16)} ${(built || '(none)').padEnd(40)} ${origin}`)
}

if (wrong) {
  console.error(
    `\n${wrong} address(es) in the build are not the ones asked for: do not publish it.`,
  )
  process.exit(1)
}
