import { describe, expect, it } from 'vitest'

import { modificaEpisodio, podcastEpisodeDefinition, type NostrEvent } from '@nmc/nostr-core'
import {
  modificheDalModulo,
  moduloDaEpisodio,
  nomeDallIndirizzo,
  type ModuloEpisodio,
} from '../app/utils/episodio'

const CREATO = 1_790_000_017
const evento = {
  ...podcastEpisodeDefinition.build(
    {
      title: 'Episodio 1',
      description: 'Il primo',
      content: 'Note',
      image: 'https://b.example/c.jpg',
      audio: [
        { url: 'https://b.example/abc.mp3', mime: 'audio/mpeg', size: 10 },
        { url: 'https://b.example/abc.ogg', mime: 'audio/ogg' },
      ],
      guidOriginale: 'guid-1',
      publishedAt: CREATO - 1000,
      numero: 2,
      tipoEpisodio: 'full',
    },
    { pubkey: 'a'.repeat(64), now: CREATO },
  ),
  id: 'e'.repeat(64),
  pubkey: 'a'.repeat(64),
  sig: 'f'.repeat(128),
} as NostrEvent

describe('the episode card', () => {
  it('changes nothing when nothing is touched, seconds and type included', () => {
    expect(modificheDalModulo(evento, moduloDaEpisodio(evento))).toEqual({})
  })

  it('sends only the fields that were changed, and removes the emptied ones', () => {
    const m = moduloDaEpisodio(evento)
    expect(
      modificheDalModulo(evento, {
        ...m,
        titolo: ' Nuovo ',
        numero: '',
        immagine: '',
        tipo: 'bonus',
      }),
    ).toEqual({ title: 'Nuovo', numero: null, image: null, tipoEpisodio: 'bonus' })
  })

  it('takes the numbers a number input gives', () => {
    const m = { ...moduloDaEpisodio(evento), numero: 2, stagione: 3 } as unknown as ModuloEpisodio
    expect(modificheDalModulo(evento, m)).toEqual({ stagione: 3 })
  })

  it('renames the main audio file and keeps the other sources', () => {
    const m = { ...moduloDaEpisodio(evento), nomeFile: 'episodio-1.mp3' }
    const cambi = modificheDalModulo(evento, m)
    expect(cambi).toEqual({
      audio: [
        {
          url: 'https://b.example/abc.mp3',
          mime: 'audio/mpeg',
          size: 10,
          name: 'episodio-1.mp3',
        },
        { url: 'https://b.example/abc.ogg', mime: 'audio/ogg' },
      ],
    })
    const dopo = { ...evento, ...modificaEpisodio(evento, cambi, CREATO + 1) } as NostrEvent
    expect(moduloDaEpisodio(dopo)).toEqual(m)
  })

  it('reads the date back as it was written', () => {
    const m = { ...moduloDaEpisodio(evento), giorno: '2026-01-02', ora: '08:30' }
    const dopo = {
      ...evento,
      ...modificaEpisodio(evento, modificheDalModulo(evento, m), CREATO + 1),
    } as NostrEvent
    expect(moduloDaEpisodio(dopo)).toEqual(m)
  })

  it('tells an explicit episode with no reason from one that is not', () => {
    const m = moduloDaEpisodio(evento)
    expect(modificheDalModulo(evento, { ...m, esplicito: true })).toEqual({ contentWarning: '' })
  })

  it('names a file after its address', () => {
    expect(nomeDallIndirizzo('https://b.example/a/Puntata%201.mp3?x=1')).toBe('Puntata 1.mp3')
    expect(nomeDallIndirizzo('no')).toBe('')
  })
})
