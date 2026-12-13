import { articleDefinition, tagAggiuntivi, type NostrEvent } from '@nmc/nostr-core'
import { describe, expect, it } from 'vitest'

import {
  bozzaPiuRecente,
  bozzaSuperata,
  hashtagDalCampo,
  hashtagPerCampo,
  ordinaVersioni,
  templatePerBozza,
  type VersioneArticolo,
} from '../app/utils/articolo'

const PUBKEY = 'a'.repeat(64)

describe('the hashtags field', () => {
  it('gives back the same hashtags it was filled with', () => {
    const hashtags = ['podcast', 'nostr', 'Food & drink']
    expect(hashtagDalCampo(hashtagPerCampo(hashtags))).toEqual(hashtags)
  })

  it('reads the comma alone as a separator', () => {
    // The old reopening joined with a space: two hashtags came back as one.
    expect(hashtagDalCampo('podcast nostr')).toEqual(['podcast nostr'])
    expect(hashtagDalCampo(' podcast ,, nostr ,')).toEqual(['podcast', 'nostr'])
  })
})

describe('the template of an encrypted draft', () => {
  const input = {
    content: 'Testo',
    identifier: 'il-mio-articolo',
    title: 'Il mio articolo',
    hashtags: ['nostr'],
  }
  const extra = [
    ['g', 'u0nd9'],
    ['zap', 'f'.repeat(64), 'wss://relay.example', '1'],
  ]

  /** What reopening the draft does: the template read as an event. */
  function riapri(template: ReturnType<typeof templatePerBozza>): NostrEvent {
    return { ...template, id: '', pubkey: PUBKEY, sig: '' } as NostrEvent
  }

  it('keeps the tags the form does not write, and gives them back on reopening', () => {
    const costruito = articleDefinition.build(input, { pubkey: PUBKEY, now: 1_700_000_000 })
    const evento = riapri(templatePerBozza(costruito, extra, false))

    const dati = articleDefinition.parse(evento)
    const comeEra = articleDefinition.build(
      { ...input, hashtags: dati.hashtags },
      { pubkey: PUBKEY, now: evento.created_at },
    )
    expect(tagAggiuntivi(evento, comeEra)).toEqual(extra)
  })

  it('leaves out published_at for an article never published', () => {
    const costruito = articleDefinition.build(input, { pubkey: PUBKEY, now: 1_700_000_000 })
    const evento = riapri(templatePerBozza(costruito, [], false))
    expect(evento.tags.some((t) => t[0] === 'published_at')).toBe(false)
    expect(articleDefinition.parse(evento).publishedAt).toBeUndefined()
  })

  it('keeps the first publication of an article already out', () => {
    const costruito = articleDefinition.build(
      { ...input, publishedAt: 1_600_000_000 },
      { pubkey: PUBKEY, now: 1_700_000_000 },
    )
    const evento = riapri(templatePerBozza(costruito, [], true))
    expect(articleDefinition.parse(evento).publishedAt).toBe(1_600_000_000)
  })
})

describe('which version of an article to reopen', () => {
  const locale: VersioneArticolo = { fonte: 'locale', quando: 1000 }
  const cifrata: VersioneArticolo = { fonte: 'cifrata', quando: 2000 }
  const pubblicata: VersioneArticolo = { fonte: 'pubblicata', quando: 3000 }

  it('opens the most recent, whatever it is', () => {
    expect(ordinaVersioni([locale, cifrata, pubblicata])[0]).toEqual(pubblicata)
    expect(ordinaVersioni([pubblicata, { fonte: 'locale', quando: 4000 }])[0]?.fonte).toBe('locale')
  })

  it('prefers the published version on equal times', () => {
    const pari: VersioneArticolo = { fonte: 'locale', quando: 3000 }
    expect(ordinaVersioni([pari, pubblicata])[0]).toEqual(pubblicata)
  })

  it('warns about a draft older than the published article', () => {
    expect(bozzaSuperata(locale, [locale, pubblicata])).toBe(true)
    expect(bozzaSuperata({ fonte: 'locale', quando: 4000 }, [pubblicata])).toBe(false)
    expect(bozzaSuperata(locale, [locale, cifrata])).toBe(false)
    expect(bozzaSuperata(pubblicata, [locale, pubblicata])).toBe(false)
  })

  it('points out a draft newer than the published article', () => {
    const nuova: VersioneArticolo = { fonte: 'cifrata', quando: 4000 }
    expect(bozzaPiuRecente(pubblicata, [pubblicata, nuova])).toBe(true)
    expect(bozzaPiuRecente(pubblicata, [pubblicata, locale])).toBe(false)
    expect(bozzaPiuRecente(nuova, [pubblicata, nuova])).toBe(false)
  })
})
