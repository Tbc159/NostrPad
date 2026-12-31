import type { ClientMediaManager } from '../mediamanager/client.js'
import { ErroreServizio } from '../services/http.js'
import { sha256Hex } from '../utils/hash.js'

/**
 * Downloads an image from a URL, to work on it in the browser.
 *
 * A «reachable» image is not necessarily readable from a page: an `<img>`
 * shows it even from a server without CORS, but `fetch` and the canvas do
 * not. Whoever wants to crop a podcast cover has almost always published it
 * somewhere already, and refusing to read it sends them off to download it by
 * hand and upload it by hand.
 *
 * So two routes, in order: the direct read, which is enough with Blossom and
 * with servers that expose CORS; otherwise the media-manager, which downloads
 * the URL from its own side (where CORS does not exist) and returns the bytes
 * with the key. Only if that fails too is the image really out of reach, and
 * then we say so.
 *
 * The messages stay in Italian: they end up in the crop dialog's alert.
 */

export interface OpzioniScaricaImmagine {
  fetch?: typeof globalThis.fetch
  /** The service, when configured: it is the second route. */
  mediaManager?: Pick<ClientMediaManager, 'caricaMediaDaUrl' | 'scaricaContenuto'> | null
}

export interface ImmagineScaricata {
  blob: Blob
  /** Where the bytes came from: to say it, not to decide anything. */
  via: 'diretta' | 'servizio'
  /**
   * True when the service could not rule out a file cut short: the origin
   * server did not declare its length. The file is usable, and worth a check.
   */
  lunghezzaNonVerificata?: true
}

export type FileScaricato = ImmagineScaricata

/**
 * What kind of file is expected, and how to name it in the messages.
 *
 * The messages are Italian and grammatical, so the noun and the pronoun travel
 * with the type: «un'immagine… leggerla», «un file audio… leggerlo».
 */
export interface TipoAtteso {
  /** MIME prefixes or exact types accepted, e.g. `image/` or `text/vtt`. */
  tipi: readonly string[]
  /** «un'immagine», «un file audio». */
  nome: string
  /** The object pronoun: `la` for an image, `lo` for a file. */
  pronome: 'la' | 'lo'
  /** The prefix of the title the service archives it under. */
  prefissoTitolo: string
}

const IMMAGINE: TipoAtteso = {
  tipi: ['image/'],
  nome: "un'immagine",
  pronome: 'la',
  prefissoTitolo: 'immagine-da-url-',
}

/** An audio file, for the episodes of an imported podcast. */
export const TIPO_AUDIO: TipoAtteso = {
  tipi: ['audio/', 'video/mp4', 'application/octet-stream'],
  nome: 'un file audio',
  pronome: 'lo',
  prefissoTitolo: 'audio-da-url-',
}

/** A transcript or a chapters file: text that servers label in many ways. */
export const TIPO_TESTO: TipoAtteso = {
  tipi: ['text/', 'application/json', 'application/x-subrip', 'application/octet-stream'],
  nome: 'un file di testo',
  pronome: 'lo',
  prefissoTitolo: 'testo-da-url-',
}

/** The title the service archives the URL under: stable, so the second time is a 409 and gets reused. */
export async function titoloPerUrl(
  url: string,
  prefisso = IMMAGINE.prefissoTitolo,
): Promise<string> {
  return `${prefisso}${(await sha256Hex(url)).slice(0, 16)}`
}

/**
 * A file that could not be downloaded, and whether the cause is the server's.
 *
 * `delServer` is true when the direct read failed without an answer — what a
 * browser sees of a server without CORS, or of one it cannot reach — and the
 * service could not stand in for it, or there is none. That holds for every
 * file on the same server, so whoever downloads many of them can stop trying
 * after the first. An HTTP error or a file of the wrong type is about that one
 * file: `delServer` is false. So is a service that is up and says what went
 * wrong with this file — a 404 on the old host, a download cut short, a size
 * over the limit.
 */
export class ErroreScaricamento extends Error {
  constructor(
    message: string,
    readonly delServer: boolean,
  ) {
    super(message)
    this.name = 'ErroreScaricamento'
  }
}

/** The bytes received are not the ones the service downloaded. */
class FileAlterato extends Error {}

/** Statuses of the service that are about the file asked for, not about the service. */
const STATI_DEL_FILE = new Set([400, 404, 409, 413, 415])

/**
 * Whether the service's failure is about this one file.
 *
 * A 502 is, only when it carries a reason: the service speaks, and could not
 * get this file. Without one it is the proxy, and the service is down. A wrong
 * key, a full disk, too many requests would stop the other files too.
 */
function riguardaIlFile(e: unknown): boolean {
  if (e instanceof FileAlterato) return true
  if (!(e instanceof ErroreServizio) || e.stato === null) return false
  return STATI_DEL_FILE.has(e.stato) || (e.stato === 502 && !!e.dettaglio)
}

/** Below this, a declared size is a placeholder (0, 1…), not a measure. */
const PESO_CREDIBILE = 10_000

/**
 * Whether a file's size is far from the one its feed declares.
 *
 * An enclosure's `length` is often approximate, and a host that inserts ads
 * serves a different size every time: only a difference above 10% is worth
 * mentioning, and never a reason to refuse the file.
 */
export function pesoLontano(ricevuti: number, dichiarati: number | undefined): boolean {
  if (!dichiarati || dichiarati < PESO_CREDIBILE) return false
  return Math.abs(ricevuti - dichiarati) > dichiarati * 0.1
}

function accettato(tipo: string, atteso: TipoAtteso): boolean {
  const base = tipo.toLowerCase().split(';')[0]?.trim() ?? ''
  return atteso.tipi.some((t) => (t.endsWith('/') ? base.startsWith(t) : base === t))
}

/**
 * Downloads a file from a URL, directly or through the service.
 *
 * The same two routes as for images, for any type: an imported podcast's
 * audio, transcripts and chapters sit on the old host, which may well not
 * expose CORS.
 */
export async function scaricaFile(
  url: string,
  atteso: TipoAtteso,
  opzioni: OpzioniScaricaImmagine = {},
): Promise<FileScaricato> {
  const eseguiFetch = opzioni.fetch ?? globalThis.fetch
  const leggi = `legger${atteso.pronome}`
  let primoErrore: string
  // No answer at all: what a browser sees of a server without CORS.
  let senzaRisposta = false

  try {
    let risposta: Response
    try {
      risposta = await eseguiFetch(url, { mode: 'cors' })
    } catch (e) {
      senzaRisposta = true
      throw e
    }
    if (!risposta.ok) throw new Error(`il server ha risposto ${risposta.status}`)
    const blob = await risposta.blob()
    if (blob.type && !accettato(blob.type, atteso)) {
      throw new Error(`non è ${atteso.nome} (${blob.type})`)
    }
    return { blob, via: 'diretta' }
  } catch (e) {
    primoErrore = e instanceof Error ? e.message : String(e)
  }

  if (!opzioni.mediaManager) {
    throw new ErroreScaricamento(
      senzaRisposta
        ? `${primoErrore}: il server non permette di ${leggi} da un’altra pagina, e non c’è un servizio configurato che ${atteso.pronome} scarichi al posto tuo.`
        : primoErrore,
      senzaRisposta,
    )
  }

  try {
    const voce = await opzioni.mediaManager.caricaMediaDaUrl(
      url,
      await titoloPerUrl(url, atteso.prefissoTitolo),
    )
    const blob = await opzioni.mediaManager.scaricaContenuto(
      voce.content_url ?? `/media/${voce.id}/content`,
    )
    // The service says what it downloaded: anything else was damaged on the
    // way here, and must not reach Blossom. The media-manager sends no hash.
    if (voce.sha256 && (await sha256Hex(await blob.arrayBuffer())) !== voce.sha256) {
      throw new FileAlterato('il file ricevuto è diverso da quello scaricato dal servizio: riprova')
    }
    return {
      blob,
      via: 'servizio',
      ...(voce.length_verified === false ? { lunghezzaNonVerificata: true as const } : {}),
    }
  } catch (e) {
    const secondo = e instanceof Error ? e.message : String(e)
    throw new ErroreScaricamento(
      `${primoErrore}: il server non permette di ${leggi} da un’altra pagina, e nemmeno il servizio è riuscito a scaricar${atteso.pronome} (${secondo}).`,
      // One file gone wrong says nothing about the other files of its server.
      senzaRisposta && !riguardaIlFile(e),
    )
  }
}

export function scaricaImmagine(
  url: string,
  opzioni: OpzioniScaricaImmagine = {},
): Promise<ImmagineScaricata> {
  return scaricaFile(url, IMMAGINE, opzioni)
}

/**
 * The servers whose files could not be read, during one run over many files.
 *
 * Importing a podcast copies one file per episode, nearly always from the
 * same host. When that host lets no browser read its files and the service
 * cannot stand in, every attempt fails the same way — slowly, when the service
 * is configured but out of reach. The first failure is remembered by host and
 * the following files from it are not tried again. A new run starts afresh:
 * a key entered in the meantime, a service back online, are given their
 * chance.
 */
export class ServerNonLeggibili {
  private readonly motivi = new Map<string, string>()

  private static host(url: string): string | null {
    try {
      return new URL(url).host.toLowerCase()
    } catch {
      return null
    }
  }

  /** Why the server of this URL was given up on, or `null` when it was not. */
  motivo(url: string): string | null {
    const host = ServerNonLeggibili.host(url)
    return host ? (this.motivi.get(host) ?? null) : null
  }

  /** Remembers the server of this URL, when the error was the server's. */
  ricorda(url: string, errore: unknown): void {
    if (!(errore instanceof ErroreScaricamento) || !errore.delServer) return
    const host = ServerNonLeggibili.host(url)
    if (host && !this.motivi.has(host)) this.motivi.set(host, errore.message)
  }

  /** The hosts given up on, for a summary. */
  get host(): string[] {
    return [...this.motivi.keys()]
  }

  azzera(): void {
    this.motivi.clear()
  }
}
