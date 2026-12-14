import { describe, expect, it } from 'vitest'

import {
  conNomeProfilo,
  nomeDelProfilo,
  nomeDellIdentita,
  type VoceIdentita,
} from '../app/utils/identita'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

describe("a profile's name", () => {
  it('prefers the display name, then the name', () => {
    expect(nomeDelProfilo({ display_name: ' Pad ', name: 'pad' })).toBe('Pad')
    expect(nomeDelProfilo({ display_name: '  ', name: 'pad' })).toBe('pad')
    expect(nomeDelProfilo({})).toBeNull()
    expect(nomeDelProfilo(null)).toBeNull()
  })
})

describe('the name shown for a saved identity', () => {
  const salvata: VoceIdentita = { pubkey: B, nomeProfilo: 'Podcast', etichetta: 'Show' }

  it('shows the name last read for an identity that is not active', () => {
    expect(nomeDellIdentita(salvata, { pubkey: A, nome: 'Pad' })).toBe('Podcast')
  })

  it("shows the active identity's fresh name over the one kept", () => {
    expect(nomeDellIdentita(salvata, { pubkey: B, nome: 'New name' })).toBe('New name')
  })

  it('keeps the name last read while the active profile has not arrived', () => {
    expect(nomeDellIdentita(salvata, { pubkey: B, nome: null })).toBe('Podcast')
  })

  it("falls back to the client's label, then to nothing", () => {
    expect(nomeDellIdentita({ pubkey: B, etichetta: 'Show' }, { pubkey: A, nome: null })).toBe(
      'Show',
    )
    expect(nomeDellIdentita({ pubkey: B }, { pubkey: A, nome: null })).toBeNull()
  })
})

describe('recording a profile name', () => {
  const salvate: (VoceIdentita & { modo: string })[] = [
    { modo: 'nip07', pubkey: A },
    { modo: 'locale', pubkey: B, etichetta: 'Show' },
  ]

  it('records it on its identity alone, keeping the rest', () => {
    const dopo = conNomeProfilo(salvate, B, ' Podcast ')
    expect(dopo[0]).toBe(salvate[0])
    expect(dopo[1]).toEqual({
      modo: 'locale',
      pubkey: B,
      etichetta: 'Show',
      nomeProfilo: 'Podcast',
    })
  })

  it('removes it when the profile no longer has a name', () => {
    const conNome = conNomeProfilo(salvate, B, 'Podcast')
    expect(conNomeProfilo(conNome, B, null)[1]).toEqual(salvate[1])
  })

  it('gives back the same list when nothing changes', () => {
    const conNome = conNomeProfilo(salvate, B, 'Podcast')
    expect(conNomeProfilo(conNome, B, 'Podcast')).toBe(conNome)
    expect(conNomeProfilo(salvate, A, null)).toBe(salvate)
    expect(conNomeProfilo(salvate, 'c'.repeat(64), 'Nobody')).toBe(salvate)
  })
})
