import { describe, expect, it } from 'vitest'

import { etichettaVersione, urlCommit, type InfoVersione } from '../app/utils/versione'

const testi = { senzaCommit: 'unknown commit' }
const base: InfoVersione = {
  versione: '0.1.0',
  commit: '0cc87f6',
  build: '2026-12-29T12:00:00.000Z',
  repository: 'https://github.com/Tbc159/NostrPad',
}

describe('the running version', () => {
  it('names the version and the commit', () => {
    expect(etichettaVersione(base, testi)).toBe('v0.1.0 · 0cc87f6')
  })

  it('says so when the build had no git', () => {
    expect(etichettaVersione({ ...base, commit: null }, testi)).toBe('v0.1.0 · unknown commit')
  })

  it("links the commit on the repository's site, only when both are known", () => {
    expect(urlCommit(base)).toBe('https://github.com/Tbc159/NostrPad/commit/0cc87f6')
    expect(urlCommit({ ...base, commit: null })).toBeNull()
    expect(urlCommit({ ...base, repository: null })).toBeNull()
  })
})
