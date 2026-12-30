import { describe, expect, it } from 'vitest'

import {
  ErroreScaricamento,
  ServerNonLeggibili,
  TIPO_AUDIO,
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
