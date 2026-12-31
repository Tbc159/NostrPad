import { EMPTY, catchError, lastValueFrom, takeUntil, takeWhile, timer, toArray } from 'rxjs'
import type { RelayPool } from 'applesauce-relay'

import { classifyKind } from '../kinds/classify.js'
import { addressOf } from '../kinds/tags.js'
import type { NostrEvent } from '../kinds/types.js'
import { mergeRelayLists, normalizeRelayUrl } from './pool.js'

/**
 * Reading events from the relays.
 *
 * A filter sent to several relays comes back with the same events repeated
 * and, for addressables, with **different versions of the same event**: each
 * relay keeps the last one it saw, and they need not be the same. Putting
 * that disorder back together is this module's job.
 */

/** A NIP-01 filter, in the shape the client needs. */
export interface Filtro {
  ids?: string[]
  authors?: string[]
  kinds?: number[]
  since?: number
  until?: number
  limit?: number
  search?: string
  [tag: `#${string}`]: string[] | undefined
}

export interface OpzioniLettura {
  /** The overall time limit, in milliseconds. */
  timeoutMs?: number
}

const TIMEOUT_PREDEFINITO = 8_000

/**
 * Queries the relays and returns the events collected.
 *
 * It does not throw when relays do not answer: it returns whatever arrived
 * before the deadline, even if that is nothing. A feed showing three notes
 * out of five is useful; one that errors out because a relay is down is not.
 */
export async function requestEvents(
  pool: RelayPool,
  relays: readonly string[],
  filtri: Filtro | Filtro[],
  opzioni: OpzioniLettura = {},
): Promise<NostrEvent[]> {
  const sorgenti = mergeRelayLists(relays)
  if (sorgenti.length === 0) return []

  const limite = opzioni.timeoutMs ?? TIMEOUT_PREDEFINITO

  return lastValueFrom(
    pool.request(sorgenti, filtri as never, { timeout: limite }).pipe(
      // Both before `toArray`: at the deadline, or on an error, what has
      // arrived is kept instead of being thrown away with the rest.
      takeUntil(timer(limite)),
      // A relay that closes badly must not make reading from the others fail.
      catchError(() => EMPTY),
      toArray(),
    ),
  )
}

/** Newest to oldest, with the id as a deterministic tie-break. */
export function ordinaPerData(eventi: readonly NostrEvent[]): NostrEvent[] {
  return [...eventi].sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id))
}

/**
 * Keeps a single version of every replaceable event.
 *
 * Different relays can hold different versions of the same addressable or
 * replaceable event: without this step the same meeting would appear twice in
 * the calendar, once with the old title and once with the new one.
 *
 * The criterion is NIP-01's: the highest `created_at` wins and, at the same
 * instant, the lexicographically lower id. The tie-break rule is not an
 * aesthetic detail — it is what makes different clients converge on the same
 * version instead of each showing one of their own.
 */
export function ultimaVersione(eventi: readonly NostrEvent[]): NostrEvent[] {
  const migliori = new Map<string, NostrEvent>()

  for (const evento of eventi) {
    const classe = classifyKind(evento.kind)
    const chiave =
      classe === 'addressable' || classe === 'replaceable' ? addressOf(evento) : `id:${evento.id}`

    const attuale = migliori.get(chiave)
    if (attuale === undefined) {
      migliori.set(chiave, evento)
      continue
    }
    if (
      evento.created_at > attuale.created_at ||
      (evento.created_at === attuale.created_at && evento.id < attuale.id)
    ) {
      migliori.set(chiave, evento)
    }
  }

  return [...migliori.values()]
}

/** Reading, deduplication and ordering in one pass: the normal case. */
export async function loadTimeline(
  pool: RelayPool,
  relays: readonly string[],
  filtri: Filtro | Filtro[],
  opzioni: OpzioniLettura = {},
): Promise<NostrEvent[]> {
  return ordinaPerData(ultimaVersione(await requestEvents(pool, relays, filtri, opzioni)))
}

/**
 * Loads **one** replaceable version: the current one.
 *
 * It is what reopening an already published event for editing needs. The
 * filter asks by coordinate — kind, author and `d` tag — because that is an
 * addressable event's identity: the id changes on every rewrite, the
 * coordinate does not.
 *
 * It queries several relays and keeps the most recent version. That is not
 * pedantry: reopening an old version and publishing it again would overwrite
 * the newer one, silently erasing an edit made elsewhere.
 */
export async function loadReplaceable(
  pool: RelayPool,
  relays: readonly string[],
  coordinata: { kind: number; pubkey: string; identifier?: string },
  opzioni: OpzioniLettura = {},
): Promise<NostrEvent | null> {
  const filtro: Filtro = {
    kinds: [coordinata.kind],
    authors: [coordinata.pubkey],
    limit: 20,
  }
  // Pure replaceables (kind 0, 10000-19999) have no `d` tag: filtering on it
  // would find nothing.
  if (coordinata.identifier !== undefined && coordinata.identifier !== '') {
    filtro['#d'] = [coordinata.identifier]
  }

  const trovati = ultimaVersione(await requestEvents(pool, relays, filtro, opzioni))
  return ordinaPerData(trovati)[0] ?? null
}

/** One replaceable event, and which relays had their say about it. */
export interface CheckedRead {
  event: NostrEvent | null
  /** The relays that answered to the end (EOSE), with or without the event. */
  answered: string[]
  /** The ones that did not: unreachable, too slow, or refusing to be read. */
  silent: string[]
}

/**
 * Like `loadReplaceable`, but telling «it is not there» from «nobody said».
 *
 * `null` from `loadReplaceable` means both, which is fine for showing
 * something and dangerous for replacing it: whoever builds a new version on
 * «there is none» erases the one a slow relay was holding. Each relay is
 * asked on its own, and only an EOSE counts as an answer.
 */
export async function readReplaceable(
  pool: RelayPool,
  relays: readonly string[],
  coordinate: { kind: number; pubkey: string },
  options: OpzioniLettura = {},
): Promise<CheckedRead> {
  const limit = options.timeoutMs ?? TIMEOUT_PREDEFINITO
  const filter = { kinds: [coordinate.kind], authors: [coordinate.pubkey], limit: 20 }
  const events: NostrEvent[] = []
  const answered: string[] = []
  const silent: string[] = []

  await Promise.all(
    mergeRelayLists(relays).map(
      (url) =>
        new Promise<void>((resolve) => {
          let eose = false
          pool
            .relay(url)
            .req(filter as never, { reconnect: true })
            .pipe(
              takeUntil(timer(limit)),
              takeWhile((m) => m.type !== 'EOSE', true),
            )
            .subscribe({
              next: (m) => {
                if (m.type === 'EVENT') events.push(m.event as NostrEvent)
                else if (m.type === 'EOSE') eose = true
              },
              error: () => {
                silent.push(url)
                resolve()
              },
              complete: () => {
                ;(eose ? answered : silent).push(url)
                resolve()
              },
            })
        }),
    ),
  )
  return { event: ordinaPerData(ultimaVersione(events))[0] ?? null, answered, silent }
}

/**
 * What a checked read allows whoever is about to replace the event:
 *
 *   - `exists`: build on it;
 *   - `none`: every relay answered, and there is none;
 *   - `unsure`: none found, but some relay did not answer. Only a person who
 *     knows there is none can go on;
 *   - `unknown`: nobody answered, or the relay that counts did not. Whatever
 *     was found elsewhere may be an old version.
 *
 * @param reference the relay that must have answered — for a site, the
 *                  gateway's own, where every publication goes.
 */
export type Certainty = 'exists' | 'none' | 'unsure' | 'unknown'

export function certaintyOf(read: CheckedRead, reference?: string | null): Certainty {
  const isReference = (url: string): boolean =>
    !!reference && normalizeRelayUrl(url) === normalizeRelayUrl(reference)
  if (read.answered.length === 0 || read.silent.some(isReference)) return 'unknown'
  if (read.event) return 'exists'
  return read.silent.length ? 'unsure' : 'none'
}

/** Loads an event from its id. It works for any kind, regular ones included. */
export async function loadEventById(
  pool: RelayPool,
  relays: readonly string[],
  id: string,
  opzioni: OpzioniLettura = {},
): Promise<NostrEvent | null> {
  const trovati = await requestEvents(pool, relays, { ids: [id], limit: 1 }, opzioni)
  return trovati[0] ?? null
}

export interface PagingOptions extends OpzioniLettura {
  /** How many events to ask for per page; relays may cap it lower. */
  pageSize?: number
  /** A ceiling on the events read in all, across relays and pages. */
  maxEvents?: number
}

/**
 * Reads **every** event matching the filter, paging backwards relay by relay.
 *
 * Relays apply `limit` by `created_at`, and each one caps it at its own size:
 * a single request returns an arbitrary slice of a large catalogue — for an
 * imported podcast, whatever was signed last during the import. So each relay
 * is paged on its own with `until` (inclusive: several events can share a
 * second, deduplication is by id). A relay is exhausted when a page brings
 * nothing new; before giving up it is asked once more with `until - 1`, since
 * a page filled by a single second would otherwise stop the scroll. It is the
 * same walk the media-manager's feed service does.
 */
export async function requestAllPages(
  pool: RelayPool,
  relays: readonly string[],
  filter: Filtro,
  options: PagingOptions = {},
): Promise<NostrEvent[]> {
  const pageSize = options.pageSize ?? 500
  const maxEvents = options.maxEvents ?? 5_000
  const seen = new Map<string, NostrEvent>()

  await Promise.all(
    mergeRelayLists(relays).map(async (relay) => {
      const fromThisRelay = new Set<string>()
      let until: number | undefined
      let retried = false
      while (seen.size < maxEvents) {
        const page = await requestEvents(
          pool,
          [relay],
          { ...filter, limit: pageSize, ...(until !== undefined ? { until } : {}) },
          options,
        )
        let fresh = 0
        let oldest: number | undefined
        for (const e of page) {
          if (!seen.has(e.id)) seen.set(e.id, e)
          if (!fromThisRelay.has(e.id)) {
            fromThisRelay.add(e.id)
            fresh++
          }
          oldest = oldest === undefined ? e.created_at : Math.min(oldest, e.created_at)
        }
        if (fresh > 0 && oldest !== undefined) {
          until = oldest
          retried = false
        } else if (until !== undefined && !retried && until > 0) {
          until -= 1
          retried = true
        } else {
          break
        }
      }
    }),
  )
  return [...seen.values()]
}
