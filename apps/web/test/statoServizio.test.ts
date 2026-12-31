import { describe, expect, it } from 'vitest'

import { esitoServizio } from '../app/utils/statoServizio'

describe('the outcome of the check on the external service', () => {
  it('is good only when the service is up and accepts the key', () => {
    expect(esitoServizio({ media: true, chiave: true }, true)).toEqual({
      tono: 'successo',
      testo: 'healthy',
    })
  })

  it('tells a missing key from a refused one', () => {
    expect(esitoServizio({ media: true, chiave: false }, false).testo).toBe('keyMissing')
    expect(esitoServizio({ media: true, chiave: false }, true).testo).toBe('keyRefused')
  })

  it('does not claim the key is good when the service did not say', () => {
    expect(esitoServizio({ media: true, chiave: null }, true)).toEqual({
      tono: 'avviso',
      testo: 'healthyKeyUnknown',
    })
  })

  it('says the service is down before anything about the key', () => {
    expect(esitoServizio({ media: false, chiave: null }, true).testo).toBe('unhealthy')
    expect(esitoServizio({ media: false, chiave: false }, false).testo).toBe('unhealthy')
  })
})
