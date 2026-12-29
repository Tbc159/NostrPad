import { neventEncode, npubEncode } from 'nostr-tools/nip19'

import type { NostrEvent } from '../kinds/types.js'
import { podcastGuidPerUrl } from '../utils/uuid.js'

/**
 * Building the podcast's RSS document from its Nostr events, in the client.
 *
 * It is a port of the media-manager's `rss_builder.py` and of the selection in
 * its `feed_service.py`: the same events give the same feed, whether a service
 * serves it or the client publishes it as a static file (NIP-5A). Keeping the
 * two in step matters — an episode that changed GUID or date between the two
 * would be a new episode for every app.
 *
 * What differs, on purpose:
 *
 * - no `<!-- relays: … -->` comment at the top: it depends on which relays
 *   answered, and a static file has to be **deterministic** — the same events
 *   must give the same bytes, hence the same hash, or every check would
 *   republish an identical feed;
 * - the generator is NostrPad;
 * - Markdown → HTML is passed in by the caller, so this module stays pure and
 *   isomorphic.
 *
 * The rules shared with the service (see the service's docstrings):
 * one episode per GUID, the newest version whole; ordered by `published_at`,
 * else `created_at`, newest first; a cut, when asked for, keeps the newest by publication
 * date; nothing is invented — no category, duration or owner the events do not
 * declare.
 */

export const FEED_GENERATOR = 'NostrPad'

/**
 * The OP3 download-measurement prefix (https://op3.dev): players fetch the
 * audio through it, it counts the download and redirects to the file. An
 * https source loses its scheme, as OP3 documents; an http one keeps it.
 */
export const OP3_PREFIX = 'https://op3.dev/e/'
export function op3Url(url: string): string {
  if (url.startsWith(OP3_PREFIX)) return url
  return OP3_PREFIX + url.replace(/^https:\/\//i, '')
}
/** The file behind an OP3 address: the inverse of `op3Url`. */
export function senzaOp3(url: string): string {
  if (!url.startsWith(OP3_PREFIX)) return url
  const resto = url.slice(OP3_PREFIX.length)
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(resto) ? resto : `https://${resto}`
}
const NJUMP = 'https://njump.me/'
const MAX_CATEGORIES = 3
const LANG = /^[a-zA-Z]{2}(-[a-zA-Z]{2,8})?$/
const DECIMAL = /^\d+(\.\d+)?$/
const EPISODE_TYPES = new Set(['full', 'trailer', 'bonus'])
const SHOW_TYPES = new Set(['episodic', 'serial'])
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface BuildFeedInput {
  /** The kind 10154 card. */
  card: NostrEvent
  /** The key's kind 0 profile, for the author name when the card has none. */
  profile?: NostrEvent | null
  /** Every kind 54 of the key: selection, dedup and order happen here. */
  episodes: readonly NostrEvent[]
  pubkey: string
  /**
   * The URL the feed is published at. It is the `atom:link rel="self"` unless
   * the card declares a `feed`, and it computes the `podcast:guid` when the
   * card does not pin one.
   */
  feedUrl: string
  /** The fallback language when the card declares none. */
  lang?: string
  /** url → Content-Length, when known. Unknown lengths are written as 0, with a comment. */
  enclosureLengths?: ReadonlyMap<string, number | null>
  /** Relays to hint in the episodes' `nevent` links. */
  relayHints?: readonly string[]
  /** Markdown → HTML for `content:encoded`. Without it the description is used. */
  markdownToHtml?: (markdown: string) => string
  /**
   * A cap on the episodes, the oldest dropped. None by default: a show with
   * 1700 episodes keeps them all — leaving some out would make players
   * remove them.
   */
  maxEpisodes?: number
  /** Put the OP3 measurement prefix in front of every audio address. */
  op3?: boolean
}

export interface BuiltFeed {
  xml: string
  /** The episodes in the feed, in order. */
  episodes: NostrEvent[]
  /** Episodes without an `audio/*` source: no app would show them. */
  skipped: number
  /** Older versions of an episode, dropped for the newest one with the same GUID. */
  duplicates: number
  /** Episodes past the cap, when one was asked for: the oldest by publication date. */
  truncated: number
  podcastGuid: string
}

// ── tag helpers ─────────────────────────────────────────────────────────────

const firstTag = (e: Pick<NostrEvent, 'tags'>, name: string): string | undefined =>
  e.tags.find((t) => t[0] === name)?.[1]

const tagValues = (e: Pick<NostrEvent, 'tags'>, name: string): string[][] =>
  e.tags.filter((t) => t[0] === name).map((t) => t.slice(1))

const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** An attribute value in double quotes, escaped like Python's `quoteattr`. */
const attr = (s: string): string =>
  `"${escapeXml(s).replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;')}"`

const cdata = (s: string): string => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`

function tag(name: string, text: string | null | undefined, indent = '    '): string {
  if (text === null || text === undefined || text === '') return ''
  return `${indent}<${name}>${escapeXml(text)}</${name}>\n`
}

function attrs(pairs: [string, string][]): string {
  return pairs
    .filter(([, v]) => v)
    .map(([k, v]) => ` ${k}=${attr(v)}`)
    .join('')
}

/** RFC 822 in UTC, with English names whatever the locale. */
export function rfc822(timestamp: number): string {
  const d = new Date(timestamp * 1000)
  const p = (n: number): string => String(n).padStart(2, '0')
  return (
    `${DAYS[d.getUTCDay()]}, ${p(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ` +
    `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`
  )
}

/**
 * An absolute http(s) URL, completing a scheme-less host with `https://`, or
 * null when the value does not look like a web URL.
 */
export function absoluteUrl(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v) return null
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(v)?.[1]?.toLowerCase()
  if (scheme === 'http' || scheme === 'https') {
    try {
      return new URL(v).host ? v : null
    } catch {
      return null
    }
  }
  // "host:port/path" parses as a scheme in Python's urlparse only when the
  // part after the colon is not a port; keep it simple: a colon before the
  // first slash that is not followed by digits means another scheme.
  if (scheme && !/^[^/]+:\d+(\/|$)/.test(v)) return null
  const host = v.split('/', 1)[0] ?? ''
  if (!host.includes('.') || host.includes(' ')) return null
  return `https://${v}`
}

function nip73(e: Pick<NostrEvent, 'tags'>, prefix: string): string | null {
  for (const values of tagValues(e, 'i')) {
    const raw = values[0] ?? ''
    if (raw.startsWith(prefix) && raw.slice(prefix.length).trim()) {
      return raw.slice(prefix.length).trim()
    }
  }
  return null
}

/** `published_at` when it is a whole number, else `created_at`: date and order of the item. */
export function publicationTime(e: NostrEvent): number {
  const raw = (firstTag(e, 'published_at') ?? '').trim()
  return /^\d+$/.test(raw) ? Number(raw) : e.created_at
}

function audioSources(e: NostrEvent): [string, string][] {
  const out: [string, string][] = []
  for (const v of tagValues(e, 'audio')) {
    const url = absoluteUrl(v[0])
    const mime = v[1]
    if (url && mime && mime.toLowerCase().startsWith('audio/')) out.push([url, mime])
  }
  return out
}

/** The size the episode declares for a source (NostrPad writes it at import), or `null`. */
function declaredSize(e: NostrEvent, url: string): number | null {
  const t = e.tags.find((x) => x[0] === 'audio' && absoluteUrl(x[1]) === url)
  const n = Number(t?.[3])
  return Number.isInteger(n) && n > 0 ? n : null
}

const isExplicit = (e: NostrEvent): boolean => tagValues(e, 'content-warning').length > 0

function authorName(profile: NostrEvent | null | undefined, npub: string): string {
  if (profile) {
    try {
      const data = JSON.parse(profile.content || '{}') as Record<string, unknown>
      for (const key of ['display_name', 'displayName', 'name']) {
        const v = data[key]
        if (typeof v === 'string' && v.trim()) return v.trim()
      }
    } catch {
      // A malformed profile is no profile.
    }
  }
  return npub
}

function persons(e: NostrEvent, indent: string): string {
  let out = ''
  for (const values of tagValues(e, 'person')) {
    const name = (values[0] ?? '').trim()
    if (!name) continue
    const [role = '', group = '', img = '', href = ''] = values
      .slice(1, 5)
      .map((v) => (v ?? '').trim())
    const a = attrs([
      ['role', role],
      ['group', group],
      ['img', img ? (absoluteUrl(img) ?? '') : ''],
      ['href', href ? (absoluteUrl(href) ?? '') : ''],
    ])
    out += `${indent}<podcast:person${a}>${escapeXml(name)}</podcast:person>\n`
  }
  return out
}

function valueBlock(e: NostrEvent, indent: string): string {
  const values = tagValues(e, 'value')
  if (!values.length || !(values[0]?.[0] ?? '').trim()) return ''
  const [type = '', method = '', suggested = ''] = (values[0] ?? [])
    .slice(0, 3)
    .map((x) => (x ?? '').trim())
  const head = attrs([
    ['type', type],
    ['method', method],
    ['suggested', suggested],
  ])
  const recipients: string[] = []
  for (const r of tagValues(e, 'value-recipient')) {
    const [name = '', rtype = '', address = '', split = '', ckey = '', cval = '', fee = ''] = r
      .slice(0, 7)
      .map((x) => (x ?? '').trim())
    if (!address) continue
    const a = attrs([
      ['name', name],
      ['type', rtype],
      ['address', address],
      ['split', split],
      ['customKey', ckey],
      ['customValue', cval],
      ['fee', fee.toLowerCase() === 'true' ? 'true' : ''],
    ])
    recipients.push(`${indent}  <podcast:valueRecipient${a}/>\n`)
  }
  if (!recipients.length) return `${indent}<podcast:value${head}/>\n`
  return `${indent}<podcast:value${head}>\n${recipients.join('')}${indent}</podcast:value>\n`
}

// ── selection ───────────────────────────────────────────────────────────────

/** The GUID an episode has in the feed: the NIP-73 one when pinned, else the event's id. */
export const episodeGuid = (e: NostrEvent): string => nip73(e, 'podcast:item:guid:') ?? e.id

/**
 * One event per episode GUID: among events with the same NIP-73
 * `podcast:item:guid`, the newest `created_at` wins, whole — never merged
 * field by field. Without the tag the GUID is the event id, already unique.
 */
export function latestPerGuid(events: readonly NostrEvent[]): {
  episodes: NostrEvent[]
  duplicates: number
} {
  const best = new Map<string, NostrEvent>()
  for (const e of events) {
    const key = nip73(e, 'podcast:item:guid:') ?? `id:${e.id}`
    const current = best.get(key)
    if (
      !current ||
      e.created_at > current.created_at ||
      (e.created_at === current.created_at && e.id > current.id)
    ) {
      best.set(key, e)
    }
  }
  return { episodes: [...best.values()], duplicates: events.length - best.size }
}

// ── document ────────────────────────────────────────────────────────────────

/** The full RSS document. Deterministic: the same input gives the same bytes. */
export async function buildPodcastFeed(input: BuildFeedInput): Promise<BuiltFeed> {
  const { card, pubkey } = input
  const lengths = input.enclosureLengths ?? new Map<string, number | null>()
  const max = input.maxEpisodes ?? Number.POSITIVE_INFINITY

  const own = input.episodes.filter((e) => e.kind === 54 && e.pubkey === pubkey)
  const { episodes: unique, duplicates } = latestPerGuid(own)
  const playable = unique.filter((e) => audioSources(e).length > 0)
  const skipped = unique.length - playable.length
  playable.sort((a, b) => {
    const d = publicationTime(b) - publicationTime(a)
    return d !== 0 ? d : a.id < b.id ? 1 : a.id > b.id ? -1 : 0
  })
  const truncated = Math.max(0, playable.length - max)
  const chosen = playable.slice(0, max)

  const npub = npubEncode(pubkey)
  const title = firstTag(card, 'title') || npub
  const description = firstTag(card, 'description') || ''
  const image = absoluteUrl(firstTag(card, 'image'))
  const website = absoluteUrl(firstTag(card, 'website')) ?? `${NJUMP}${npub}`
  const author = (firstTag(card, 'author') ?? '').trim() || authorName(input.profile, npub)
  const declaredFeed = absoluteUrl(firstTag(card, 'feed'))
  const selfUrl = declaredFeed ?? input.feedUrl
  // The identity: the NIP-73 guid when pinned, else computed on the URL the
  // feed is published at. Never from the `feed` tag: an identity does not
  // change because an address was added.
  const podcastGuid = nip73(card, 'podcast:guid:') ?? (await podcastGuidPerUrl(input.feedUrl))
  const declaredLang = (firstTag(card, 'language') ?? '').trim()
  const language = LANG.test(declaredLang) ? declaredLang.toLowerCase() : (input.lang ?? 'it')

  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>\n']
  out.push(
    '<rss version="2.0"\n' +
      '     xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"\n' +
      '     xmlns:content="http://purl.org/rss/1.0/modules/content/"\n' +
      '     xmlns:atom="http://www.w3.org/2005/Atom"\n' +
      '     xmlns:podcast="https://podcastindex.org/namespace/1.0">\n' +
      '  <channel>\n',
  )
  out.push(tag('title', title))
  out.push(tag('description', description))
  out.push(tag('link', website))
  out.push(tag('language', language))
  out.push(`    <generator>${escapeXml(FEED_GENERATOR)}</generator>\n`)
  out.push(`    <atom:link href=${attr(selfUrl)} rel="self" type="application/rss+xml"/>\n`)
  if (declaredFeed) {
    out.push(`    <itunes:new-feed-url>${escapeXml(declaredFeed)}</itunes:new-feed-url>\n`)
  }
  out.push(`    <podcast:guid>${escapeXml(podcastGuid)}</podcast:guid>\n`)
  if (image) {
    out.push(
      '    <image>\n' +
        `      <url>${escapeXml(image)}</url>\n` +
        `      <title>${escapeXml(title)}</title>\n` +
        `      <link>${escapeXml(website)}</link>\n` +
        '    </image>\n' +
        `    <itunes:image href=${attr(image)}/>\n`,
    )
  } else {
    out.push('    <!-- no image in the kind 10154 card: Apple requires itunes:image -->\n')
  }
  out.push(tag('itunes:author', author))
  const email = (firstTag(card, 'email') ?? '').trim()
  if (email) {
    out.push(
      '    <itunes:owner>\n' +
        `      <itunes:name>${escapeXml(author)}</itunes:name>\n` +
        `      <itunes:email>${escapeXml(email)}</itunes:email>\n` +
        '    </itunes:owner>\n',
    )
  }
  let categories = 0
  for (const values of tagValues(card, 'category')) {
    const main = (values[0] ?? '').trim()
    if (!main) continue
    const sub = (values[1] ?? '').trim()
    out.push(
      sub
        ? `    <itunes:category text=${attr(main)}>\n      <itunes:category text=${attr(sub)}/>\n    </itunes:category>\n`
        : `    <itunes:category text=${attr(main)}/>\n`,
    )
    if (++categories >= MAX_CATEGORIES) break
  }
  out.push(`    <itunes:explicit>${isExplicit(card) ? 'true' : 'false'}</itunes:explicit>\n`)
  const showType = (firstTag(card, 'type') ?? '').trim().toLowerCase()
  if (SHOW_TYPES.has(showType)) out.push(`    <itunes:type>${showType}</itunes:type>\n`)
  out.push(persons(card, '    '))
  out.push(valueBlock(card, '    '))
  for (const values of tagValues(card, 'funding')) {
    const url = absoluteUrl(values[0])
    if (url) {
      out.push(
        `    <podcast:funding url=${attr(url)}>${escapeXml((values[1] ?? '').trim())}</podcast:funding>\n`,
      )
    }
  }
  if (chosen.length) {
    out.push(tag('lastBuildDate', rfc822(Math.max(...chosen.map(publicationTime)))))
  }

  for (const e of chosen)
    out.push(
      item(e, pubkey, lengths, input.relayHints ?? [], input.markdownToHtml, input.op3 === true),
    )

  if (skipped) out.push(`    <!-- skipped: ${skipped} without audio -->\n`)
  if (duplicates) out.push(`    <!-- duplicates dropped: ${duplicates} -->\n`)
  if (truncated) out.push(`    <!-- truncated: ${truncated} oldest episodes past the limit -->\n`)
  out.push('  </channel>\n</rss>\n')

  return { xml: out.join(''), episodes: chosen, skipped, duplicates, truncated, podcastGuid }
}

function item(
  e: NostrEvent,
  pubkey: string,
  lengths: ReadonlyMap<string, number | null>,
  relayHints: readonly string[],
  markdownToHtml: ((md: string) => string) | undefined,
  op3 = false,
): string {
  const title = firstTag(e, 'title') ?? ''
  const description = firstTag(e, 'description') ?? ''
  const image = absoluteUrl(firstTag(e, 'image'))
  const sources = audioSources(e)
  const [url, mime] = sources[0] as [string, string]
  const length = lengths.get(url) ?? declaredSize(e, url)
  const servedUrl = op3 ? op3Url(url) : url
  const nevent = neventEncode({ id: e.id, relays: [...relayHints], author: pubkey, kind: e.kind })

  const body = (e.content ?? '').trim()
  const html = body && markdownToHtml ? markdownToHtml(body) : escapeXml(body || description)

  const ind = '      '
  const out: string[] = ['    <item>\n']
  out.push(tag('title', title, ind))
  out.push(tag('description', description, ind))
  if (html) out.push(`${ind}<content:encoded>${cdata(html)}</content:encoded>\n`)
  const guid = episodeGuid(e)
  out.push(`${ind}<guid isPermaLink="false">${escapeXml(guid)}</guid>\n`)
  out.push(tag('pubDate', rfc822(publicationTime(e)), ind))
  out.push(tag('link', `${NJUMP}${nevent}`, ind))
  if (image) out.push(`${ind}<itunes:image href=${attr(image)}/>\n`)
  if (length === null)
    out.push(`${ind}<!-- unknown length: the file's size could not be read -->\n`)
  out.push(`${ind}<enclosure url=${attr(servedUrl)} type=${attr(mime)} length="${length ?? 0}"/>\n`)
  const seconds = (firstTag(e, 'duration') ?? '').trim()
  if (/^\d+$/.test(seconds)) out.push(`${ind}<itunes:duration>${seconds}</itunes:duration>\n`)
  if (isExplicit(e)) out.push(`${ind}<itunes:explicit>true</itunes:explicit>\n`)
  for (const [altUrl, altMime] of sources.slice(1)) {
    const altLength = lengths.get(altUrl)
    const lengthAttr = altLength !== null && altLength !== undefined ? ` length="${altLength}"` : ''
    out.push(
      `${ind}<podcast:alternateEnclosure type=${attr(altMime)}${lengthAttr}>\n` +
        `${ind}  <podcast:source uri=${attr(altUrl)}/>\n` +
        `${ind}</podcast:alternateEnclosure>\n`,
    )
  }
  out.push(itemExtras(e, ind))
  out.push('    </item>\n')
  return out.join('')
}

function itemExtras(e: NostrEvent, ind: string): string {
  const out: string[] = []
  const season = (firstTag(e, 'season') ?? '').trim()
  if (/^\d+$/.test(season)) {
    out.push(
      `${ind}<itunes:season>${season}</itunes:season>\n${ind}<podcast:season>${season}</podcast:season>\n`,
    )
  }
  const episode = (firstTag(e, 'episode') ?? '').trim()
  if (DECIMAL.test(episode)) {
    if (/^\d+$/.test(episode)) out.push(`${ind}<itunes:episode>${episode}</itunes:episode>\n`)
    out.push(`${ind}<podcast:episode>${episode}</podcast:episode>\n`)
  }
  const type = (firstTag(e, 'episode-type') ?? '').trim().toLowerCase()
  if (EPISODE_TYPES.has(type)) out.push(`${ind}<itunes:episodeType>${type}</itunes:episodeType>\n`)
  for (const values of tagValues(e, 'transcript')) {
    const url = absoluteUrl(values[0])
    const mime = (values[1] ?? '').trim()
    if (url && mime) out.push(`${ind}<podcast:transcript url=${attr(url)} type=${attr(mime)}/>\n`)
  }
  const chapters = tagValues(e, 'chapters')[0]
  if (chapters) {
    const url = absoluteUrl(chapters[0])
    const mime = (chapters[1] ?? '').trim()
    if (url) {
      out.push(
        `${ind}<podcast:chapters url=${attr(url)} type=${attr(mime || 'application/json+chapters')}/>\n`,
      )
    }
  }
  out.push(persons(e, ind))
  out.push(valueBlock(e, ind))
  return out.join('')
}
