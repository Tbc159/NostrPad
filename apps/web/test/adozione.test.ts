import { afterEach, describe, expect, it, vi } from 'vitest'

import { campiDaCompletare, type CampiAdottabili } from '../app/utils/adozione'
import { entroIlTempo } from '../app/utils/attesa'

const dalFeed = (): CampiAdottabili => ({
  titolo: 'Show from Spotify',
  descrizione: 'What the listeners read',
  immagine: 'https://example.com/cover.jpg',
  lingua: '',
  email: '',
  autore: 'Host',
  categoria: null,
})

describe('adopting an existing podcast card', () => {
  it("keeps the feed's values where both have one", () => {
    const patch = campiDaCompletare(dalFeed(), {
      title: 'Card title',
      description: 'Card description',
      image: 'https://example.com/card.jpg',
      autore: 'Someone else',
      categories: [],
    })
    expect(patch).toEqual({})
  })

  it('fills what the feed leaves empty from the card', () => {
    const patch = campiDaCompletare(dalFeed(), {
      title: 'Card title',
      language: 'it',
      email: 'show@example.com',
      categories: [{ principale: 'Technology' }],
    })
    expect(patch).toEqual({
      lingua: 'it',
      email: 'show@example.com',
      categoria: { principale: 'Technology' },
    })
  })

  it('treats blank values as empty, on both sides', () => {
    const campi = { ...dalFeed(), titolo: '   ', email: ' ' }
    const patch = campiDaCompletare(campi, { title: 'Card title', email: '  ', categories: [] })
    expect(patch).toEqual({ titolo: 'Card title' })
  })
})

describe('a request with a time limit', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns what the request returns, in time', async () => {
    const scaduta = vi.fn(() => new Error('late'))
    await expect(entroIlTempo(Promise.resolve('signed'), 1000, scaduta)).resolves.toBe('signed')
    expect(scaduta).not.toHaveBeenCalled()
  })

  it("passes the request's own error on", async () => {
    await expect(
      entroIlTempo(Promise.reject(new Error('refused')), 1000, () => new Error('late')),
    ).rejects.toThrow('refused')
  })

  it('fails with the given error when no answer comes, and calls back once', async () => {
    vi.useFakeTimers()
    const scaduta = vi.fn(() => new Error('no answer from the signer'))
    const mai = new Promise<string>(() => {})
    const esito = expect(entroIlTempo(mai, 120_000, scaduta)).rejects.toThrow(
      'no answer from the signer',
    )
    await vi.advanceTimersByTimeAsync(120_000)
    await esito
    expect(scaduta).toHaveBeenCalledTimes(1)
  })

  it('leaves no timer behind once answered', async () => {
    vi.useFakeTimers()
    const scaduta = vi.fn(() => new Error('late'))
    await entroIlTempo(Promise.resolve(1), 120_000, scaduta)
    expect(vi.getTimerCount()).toBe(0)
    expect(scaduta).not.toHaveBeenCalled()
  })
})
