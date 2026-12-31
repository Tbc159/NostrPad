import { describe, expect, it } from 'vitest'

import { ErroreServizio } from '../src/services/http.js'
import { sha256Hex } from '../src/utils/hash.js'
import {
  ErroreScaricamento,
  ServerNonLeggibili,
  TIPO_AUDIO,
  pesoLontano,
  scaricaFile,
} from '../src/media/download.js'

/**
 * When a download fails because of the server — no answer, as a browser sees
 * a server without CORS — and when because of the one file: only the first
 * case lets an import stop trying the other files of the same server.
 */

const MP3 = new Blob([new Uint8Array([73, 68, 51])], { type: 'audio/mpeg' })

const senzaCors: typeof fetch = async () => {
  throw new TypeError('Failed to fetch')
}
const nonTrovato: typeof fetch = async () => new Response('no', { status: 404 })
const tipoSbagliato: typeof fetch = async () =>
  new Response(new Blob(['<html>'], { type: 'text/html' }), { status: 200 })

const servizioGiu = {
  async caricaMediaDaUrl(): Promise<never> {
    throw new Error('Non è stato possibile raggiungere il servizio')
  },
  async scaricaContenuto(): Promise<Blob> {
    return MP3
  },
}

async function errore(p: Promise<unknown>): Promise<ErroreScaricamento> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(ErroreScaricamento)
    return e as ErroreScaricamento
  }
  throw new Error('expected a failure')
}

describe('a failed download, and whose fault it is', () => {
  it('blames the server when it does not answer and there is no service', async () => {
    const e = await errore(
      scaricaFile('https://cdn.esempio/1.mp3', TIPO_AUDIO, { fetch: senzaCors }),
    )
    expect(e.delServer).toBe(true)
    expect(e.message).toContain('non c’è un servizio configurato')
  })

  it('blames the server when the service cannot stand in either', async () => {
    const e = await errore(
      scaricaFile('https://cdn.esempio/1.mp3', TIPO_AUDIO, {
        fetch: senzaCors,
        mediaManager: servizioGiu,
      }),
    )
    expect(e.delServer).toBe(true)
    expect(e.message).toContain('nemmeno il servizio')
  })

  const conErrore = (stato: number | null, dettaglio?: string) =>
    errore(
      scaricaFile('https://cdn.esempio/1.mp3', TIPO_AUDIO, {
        fetch: senzaCors,
        mediaManager: {
          ...servizioGiu,
          async caricaMediaDaUrl(): Promise<never> {
            throw new ErroreServizio('no', stato, dettaglio)
          },
        },
      }),
    )

  it('blames the file when the service is up and says what is wrong with it', async () => {
    expect((await conErrore(502, 'il server remoto ha risposto 404')).delServer).toBe(false)
    expect((await conErrore(413)).delServer).toBe(false)
    expect((await conErrore(415)).delServer).toBe(false)
  })

  it('keeps giving up when the other files would fail too', async () => {
    // Down behind its proxy, out of reach, a wrong key, too many requests, no space.
    for (const stato of [502, null, 401, 429, 507]) {
      expect((await conErrore(stato)).delServer).toBe(true)
    }
  })

  it('blames the file for an HTTP error', async () => {
    const e = await errore(
      scaricaFile('https://cdn.esempio/1.mp3', TIPO_AUDIO, { fetch: nonTrovato }),
    )
    expect(e.delServer).toBe(false)
    expect(e.message).toBe('il server ha risposto 404')
  })

  it('blames the file for the wrong type', async () => {
    const e = await errore(
      scaricaFile('https://cdn.esempio/1.mp3', TIPO_AUDIO, { fetch: tipoSbagliato }),
    )
    expect(e.delServer).toBe(false)
  })
})

describe('the servers given up on during a run', () => {
  const delServer = new ErroreScaricamento('il server non permette di leggerlo', true)
  const delFile = new ErroreScaricamento('il server ha risposto 404', false)

  it('remembers a server by host, for its other files', () => {
    const m = new ServerNonLeggibili()
    m.ricorda('https://CDN.esempio/a/1.mp3', delServer)
    expect(m.motivo('https://cdn.esempio/b/2.mp3')).toBe('il server non permette di leggerlo')
    expect(m.motivo('https://altro.esempio/3.mp3')).toBeNull()
    expect(m.host).toEqual(['cdn.esempio'])
  })

  it("does not remember a file's own error, nor a foreign one", () => {
    const m = new ServerNonLeggibili()
    m.ricorda('https://cdn.esempio/1.mp3', delFile)
    m.ricorda('https://cdn.esempio/1.mp3', new Error('anything'))
    expect(m.motivo('https://cdn.esempio/2.mp3')).toBeNull()
  })

  it('keeps the first reason, and forgets everything on a new run', () => {
    const m = new ServerNonLeggibili()
    m.ricorda('https://cdn.esempio/1.mp3', delServer)
    m.ricorda('https://cdn.esempio/2.mp3', new ErroreScaricamento('altro', true))
    expect(m.motivo('https://cdn.esempio/9.mp3')).toBe('il server non permette di leggerlo')
    m.azzera()
    expect(m.motivo('https://cdn.esempio/9.mp3')).toBeNull()
  })

  it('ignores an address that is not a URL', () => {
    const m = new ServerNonLeggibili()
    m.ricorda('non un url', delServer)
    expect(m.motivo('non un url')).toBeNull()
  })
})

describe('a file that comes through the service', () => {
  const servizio = (voce: { sha256?: string; length_verified?: boolean }) => ({
    async caricaMediaDaUrl(_url: string, title: string) {
      return { id: 1, title, filename: '1.mp3', media_type: 'audio/mpeg', ...voce }
    },
    async scaricaContenuto(): Promise<Blob> {
      return MP3
    },
  })
  const scarica = (voce: { sha256?: string; length_verified?: boolean }) =>
    scaricaFile('https://cdn.esempio/1.mp3', TIPO_AUDIO, {
      fetch: senzaCors,
      mediaManager: servizio(voce),
    })

  it('is accepted when its hash is the declared one', async () => {
    const sha256 = await sha256Hex(await MP3.arrayBuffer())
    const r = await scarica({ sha256, length_verified: true })
    expect(r).toEqual({ blob: MP3, via: 'servizio' })
  })

  it('is refused when its hash differs, without blaming the server', async () => {
    const e = await errore(scarica({ sha256: '0'.repeat(64), length_verified: true }))
    expect(e.message).toContain('diverso da quello scaricato dal servizio')
    expect(e.delServer).toBe(false)
  })

  it('is accepted from a service that declares no hash', async () => {
    expect(await scarica({})).toEqual({ blob: MP3, via: 'servizio' })
  })

  it('is marked when the origin declared no length', async () => {
    expect((await scarica({ length_verified: false })).lunghezzaNonVerificata).toBe(true)
  })
})

describe('a size far from the declared one', () => {
  it('is reported above 10%, either way', () => {
    expect(pesoLontano(890_000, 1_000_000)).toBe(true)
    expect(pesoLontano(1_110_000, 1_000_000)).toBe(true)
    expect(pesoLontano(900_000, 1_000_000)).toBe(false)
    expect(pesoLontano(1_100_000, 1_000_000)).toBe(false)
  })

  it('is not judged without a credible declaration', () => {
    expect(pesoLontano(5_000_000, undefined)).toBe(false)
    expect(pesoLontano(5_000_000, 0)).toBe(false)
    expect(pesoLontano(5_000_000, 1)).toBe(false)
  })
})
