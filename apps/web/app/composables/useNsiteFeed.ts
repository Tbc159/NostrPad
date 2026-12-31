import {
  NSITE_ROOT_KIND,
  buildPodcastFeed,
  buildRootManifest,
  certaintyOf,
  episodeGuid,
  episodiCheSparirebbero,
  inputDaVoceDelFeed,
  leggiFeedEsterno,
  loadReplaceable,
  mergeRelayLists,
  normalizeNsitePath,
  nsiteFiles,
  nsiteGatewayUrl,
  nsiteHashFor,
  podcastEpisodeDefinition,
  podcastGuidPerUrl,
  podcastMetadataDefinition,
  readReplaceable,
  requestAllPages,
  riassumiFeedPodcast,
  schedaConGuid,
  schedaModificata,
  sha256Hex,
  type BuiltFeed,
  type Certainty,
  type EpisodioFeed,
  type NostrEvent,
  type RiassuntoFeed,
} from '@nmc/nostr-core'

import { markdownDaHtml, renderMarkdown } from './useMarkdown'

/** Above this size a feed loads slowly in the apps, and some refuse it. */
export const FEED_HEAVY_BYTES = 4 * 1024 * 1024

/** Public relays offered for «Search other relays»; the user can change the list. */
export const RELAYS_TO_SEARCH = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.band',
]

export interface NsiteFeedDraft {
  built: BuiltFeed
  sha256: string
  /** The public URL on the gateway. */
  url: string
  /** The root manifest on the relays now, if any. */
  manifest: NostrEvent | null
  /** How far «there is a site» or «there is none» can be trusted. */
  site: Certainty
  /** The relays that did not answer about the site. */
  silent: string[]
  /** True when the manifest already serves exactly these bytes at the path. */
  upToDate: boolean
  /** Enclosures whose size could not be read from the browser. */
  unknownLengths: number
  /** The feed's size in bytes. */
  bytes: number
  /** Whether the audio addresses carry the OP3 prefix. */
  op3: boolean
  /** The feed the site serves now, when it could be read. */
  publishedXml: string | null
  /** Episodes of the published feed this one would drop: publishing is blocked while any are left. */
  lost: EpisodioFeed[]
  /** The card, to write the show's identity in after the first publication. */
  card: NostrEvent
}

export interface ServerCheck {
  server: string
  ok: boolean
  detail: string
}

export interface NsiteFeedCheck {
  manifest: NostrEvent
  sha256: string
  servers: ServerCheck[]
  summary: RiassuntoFeed | null
}

/**
 * The podcast's RSS feed as a static file on the key's NIP-5A root site.
 *
 * The client builds the feed from the key's own events — the same document
 * the media-manager serves, see `buildPodcastFeed` — uploads it to Blossom
 * and signs a kind 15128 manifest that maps the chosen path to its hash. Any
 * NIP-5A gateway then serves it at `https://<npub>.<gateway>/<path>`, and a
 * reverse proxy on the creator's own domain can serve the same bytes under a
 * name that is theirs.
 *
 * A static feed does not update itself: after each new episode it has to be
 * built and published again. Building is free — when the bytes are the ones
 * already published nothing is signed — so «Prepare» can be pressed at will.
 *
 * Checking cannot go through the gateway: its responses carry no CORS headers,
 * so the browser may not read them. It does what the gateway does instead —
 * reads the manifest from the relays and the blob from Blossom, and checks the
 * hash — which is what the gateway will serve.
 */
export function useNsiteFeed() {
  const { t } = useI18n()
  const pool = useRelayPool()
  const identity = useIdentity()
  const config = useClientConfig()
  const blossom = useBlossom()
  const publisher = usePublish()
  /** A second channel for the card and the restored episodes, so the feed's result stays readable. */
  const extra = usePublish()
  const op3 = useOp3()
  const { public: pub } = useRuntimeConfig()

  const gateway = computed(() => String(pub.nsiteGateway ?? '').trim())
  const nsiteRelay = computed(() => String(pub.nsiteRelay ?? '').trim())

  /** The relays to read the key's events and manifest from. */
  const sources = computed(() =>
    mergeRelayLists(
      config.value.readRelays,
      config.value.writeRelays,
      nsiteRelay.value ? [nsiteRelay.value] : [],
    ),
  )
  /** Where the manifest goes: the write relays, plus the gateway's own relay when there is one. */
  const destinations = computed(() =>
    mergeRelayLists(config.value.writeRelays, nsiteRelay.value ? [nsiteRelay.value] : []),
  )

  const busy = ref<null | 'preparing' | 'publishing' | 'checking'>(null)
  const error = ref<string | null>(null)
  const draft = ref<NsiteFeedDraft | null>(null)
  const check = ref<NsiteFeedCheck | null>(null)
  const uploadedTo = ref<string[]>([])
  /** What the last «search» or «restore» did, in a line. */
  const recovery = ref<{ found: number; restored: number; failed: string[] } | null>(null)
  /** The show's identity, once written into the card by this session. */
  const guidWritten = ref<string | null>(null)
  /** The card as last read, and whether the site already serves a feed at the path. */
  const card = ref<NostrEvent | null>(null)
  const feedPublished = ref(false)
  /** What the last reading of the site was worth: see `certaintyOf`. */
  const site = ref<Certainty>('unknown')
  /** The user says this key has no site, where the relays could not. */
  const noSiteConfirmed = ref(false)
  /** The stable address the card declares (tag `feed`), when it does. */
  const cardAddress = computed(() => {
    if (!card.value) return null
    try {
      return podcastMetadataDefinition.parse(card.value).feedUrl ?? null
    } catch {
      return null
    }
  })

  function url(path: string): string | null {
    if (!identity.pubkey || !gateway.value) return null
    try {
      return nsiteGatewayUrl(gateway.value, identity.pubkey, path)
    } catch {
      return null
    }
  }

  /**
   * The key's root site, and whether the answer can be built upon. The
   * gateway's relay must have answered: every publication goes there, so it is
   * the one that knows.
   */
  async function readSite(
    pubkey: string,
  ): Promise<{ manifest: NostrEvent | null; site: Certainty; silent: string[] }> {
    if (!pool) return { manifest: null, site: 'unknown', silent: [...sources.value] }
    const read = await readReplaceable(
      pool,
      sources.value,
      { kind: NSITE_ROOT_KIND, pubkey },
      { timeoutMs: 8000 },
    )
    return {
      manifest: read.event,
      site: certaintyOf(read, nsiteRelay.value || null),
      silent: read.silent,
    }
  }

  /** Reads the size of each enclosure with a HEAD; `null` where the server does not say. */
  async function enclosureLengths(urls: string[]): Promise<Map<string, number | null>> {
    const lengths = new Map<string, number | null>()
    const queue = [...new Set(urls)]
    const worker = async (): Promise<void> => {
      for (let u = queue.shift(); u !== undefined; u = queue.shift()) {
        try {
          const res = await fetch(u, { method: 'HEAD', redirect: 'follow' })
          const n = Number(res.headers.get('content-length'))
          lengths.set(u, res.ok && Number.isFinite(n) && n > 0 ? n : null)
        } catch {
          lengths.set(u, null)
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
    return lengths
  }

  /** The blob a manifest maps the path to, from the first server that serves it with the right hash. */
  async function readPublished(
    manifest: NostrEvent,
    path: string,
  ): Promise<{ sha256: string; xml: string | null; servers: ServerCheck[] } | null> {
    const sha256 = nsiteHashFor(manifest, path)
    if (!sha256) return null
    // The servers the manifest names, as a gateway tries them first; the
    // configured ones only when it names none.
    const declared = manifest.tags
      .filter((t) => t[0] === 'server' && t[1])
      .map((t) => (t[1] as string).replace(/\/+$/, ''))
    const candidates = declared.length ? declared : config.value.blossomServers
    const servers: ServerCheck[] = []
    let xml: string | null = null
    for (const server of candidates) {
      try {
        const res = await fetch(`${server}/${sha256}`)
        if (!res.ok) {
          servers.push({ server, ok: false, detail: `HTTP ${res.status}` })
          continue
        }
        const bytes = new Uint8Array(await res.arrayBuffer())
        if ((await sha256Hex(bytes)) !== sha256) {
          servers.push({ server, ok: false, detail: 'hash' })
          continue
        }
        servers.push({
          server,
          ok: true,
          detail: `${bytes.length} bytes, ${res.headers.get('content-type') ?? '—'}`,
        })
        xml ??= new TextDecoder().decode(bytes)
      } catch (e) {
        servers.push({ server, ok: false, detail: e instanceof Error ? e.message : 'CORS' })
      }
    }
    return { sha256, xml, servers }
  }

  /** Builds the feed and compares it with what the root site serves now. Signs nothing. */
  async function prepare(rawPath: string): Promise<boolean> {
    error.value = null
    draft.value = null
    check.value = null
    uploadedTo.value = []
    noSiteConfirmed.value = false
    publisher.azzera()
    if (!pool || !identity.pubkey) {
      error.value = t('feed.signInFirst')
      return false
    }
    const pubkey = identity.pubkey
    busy.value = 'preparing'
    try {
      const path = normalizeNsitePath(rawPath)
      const feedUrl = url(path)
      if (!feedUrl) throw new Error(t('feed.noGateway'))

      const [showCard, profile, siteNow, episodes] = await Promise.all([
        loadReplaceable(pool, sources.value, { kind: 10154, pubkey }, { timeoutMs: 8000 }),
        loadReplaceable(pool, sources.value, { kind: 0, pubkey }, { timeoutMs: 8000 }),
        readSite(pubkey),
        requestAllPages(
          pool,
          sources.value,
          { kinds: [54], authors: [pubkey] },
          { timeoutMs: 8000 },
        ),
      ])
      if (!showCard) {
        throw new Error(t('feed.errors.noCard'))
      }
      const { manifest } = siteNow
      site.value = siteNow.site

      // A size the episode declares (written at import) needs no request: only
      // the others are asked, and a server without CORS cannot answer anyway.
      const audioUrls = episodes.flatMap((e) =>
        e.tags
          .filter((t) => t[0] === 'audio' && t[1] && !(Number(t[3]) > 0))
          .map((t) => t[1] as string),
      )
      const lengths = await enclosureLengths(audioUrls)
      card.value = showCard
      const built = await buildPodcastFeed({
        card: showCard,
        profile,
        episodes,
        pubkey,
        feedUrl,
        enclosureLengths: lengths,
        relayHints: config.value.writeRelays.slice(0, 2),
        markdownToHtml: renderMarkdown,
        op3: op3.enabled.value,
      })
      const sha256 = await sha256Hex(built.xml)
      // What the site serves now: the episodes it lists must all still be here.
      const published = manifest ? await readPublished(manifest, path) : null
      const publishedXml = published?.xml ?? null
      const lost = publishedXml
        ? episodiCheSparirebbero(riassumiFeedPodcast(publishedXml), built)
        : []
      const unknownLengths = built.episodes.filter((e) => {
        const first = e.tags.find((t) => t[0] === 'audio')
        if (!first?.[1] || Number(first[3]) > 0) return false
        return lengths.get(first[1]) == null
      }).length

      draft.value = {
        built,
        sha256,
        url: feedUrl,
        manifest,
        site: siteNow.site,
        silent: siteNow.silent,
        upToDate: manifest ? nsiteHashFor(manifest, path) === sha256 : false,
        unknownLengths,
        bytes: new TextEncoder().encode(built.xml).length,
        op3: op3.enabled.value,
        publishedXml,
        lost,
        card: showCard,
      }
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
      return false
    } finally {
      busy.value = null
    }
  }

  /** Uploads the prepared feed to Blossom, then signs and publishes the root manifest. */
  async function publish(rawPath: string): Promise<boolean> {
    const d = draft.value
    if (!d || !identity.pubkey) return false
    error.value = null
    // Never published over episodes it would drop: the apps would remove them.
    if (d.lost.length) return false
    // Nor over a site nobody could read: the new manifest would erase it.
    if (d.site === 'unknown' || (d.site === 'unsure' && !noSiteConfirmed.value)) return false
    busy.value = 'publishing'
    try {
      const path = normalizeNsitePath(rawPath)
      const blob = new Blob([d.built.xml], { type: 'application/rss+xml' })
      const { descrittore, copie } = await blossom.carica(blob, {
        mime: 'application/rss+xml',
        nome: path.slice(path.lastIndexOf('/') + 1),
      })
      if (descrittore.sha256 !== d.sha256) {
        throw new Error(t('feed.errors.altered', { hash: descrittore.sha256.slice(0, 12) }))
      }
      uploadedTo.value = copie

      // Read the manifest again right before signing: another device or tool
      // may have changed the root site since «Prepare», and building on a
      // stale version would drop its paths.
      const now = await readSite(identity.pubkey)
      if (now.site === 'unknown') {
        throw new Error(t('feed.site.unknown', { relays: now.silent.join(', ') }))
      }
      // It was not there at «Prepare», so nobody has compared its feed.
      if (now.manifest && !d.manifest) throw new Error(t('feed.site.appeared'))
      if (now.site === 'unsure' && !d.manifest && !noSiteConfirmed.value) {
        draft.value = { ...d, site: 'unsure', silent: now.silent }
        return false
      }
      const latest =
        now.manifest && d.manifest && now.manifest.created_at < d.manifest.created_at
          ? d.manifest
          : (now.manifest ?? d.manifest)
      const template = await buildRootManifest({
        previous: latest,
        files: [{ path, sha256: d.sha256 }],
        servers: copie,
        now: Math.floor(Date.now() / 1000),
      })
      const signed = await identity.firma(template)
      const ok = await publisher.pubblica(signed, destinations.value, { strategia: 'tutti' })
      if (ok) {
        draft.value = { ...d, manifest: signed, site: 'exists', silent: [], upToDate: true }
        site.value = 'exists'
        await writeGuidIntoCard(d)
      }
      return ok
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
      return false
    } finally {
      busy.value = null
    }
  }

  /** Does what a gateway does: manifest from the relays, blob from Blossom, hash checked. */
  async function verify(rawPath: string): Promise<boolean> {
    error.value = null
    check.value = null
    if (!pool || !identity.pubkey) return false
    busy.value = 'checking'
    try {
      const path = normalizeNsitePath(rawPath)
      const manifest = await loadReplaceable(
        pool,
        sources.value,
        { kind: NSITE_ROOT_KIND, pubkey: identity.pubkey },
        { timeoutMs: 8000 },
      )
      if (!manifest) throw new Error(t('feed.errors.noManifest'))
      const read = await readPublished(manifest, path)
      if (!read) {
        const paths = nsiteFiles(manifest).map((f) => f.path)
        throw new Error(
          t('feed.errors.noPath', { path, paths: paths.length ? paths.join(', ') : '—' }),
        )
      }
      const summary: RiassuntoFeed | null = read.xml ? riassumiFeedPodcast(read.xml) : null
      check.value = { manifest, sha256: read.sha256, servers: read.servers, summary }
      return read.servers.some((r) => r.ok)
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
      return false
    } finally {
      busy.value = null
    }
  }

  /**
   * The first feed publication pins the show's identity in the card: from
   * then on it no longer depends on the feed's address. One more signature,
   * once; a card that already has it is left alone.
   */
  async function writeGuidIntoCard(d: NsiteFeedDraft): Promise<void> {
    try {
      const template = schedaConGuid(d.card, d.built.podcastGuid, Math.floor(Date.now() / 1000))
      if (!template) return
      const signed = await identity.firma(template)
      if (await extra.pubblica(signed, config.value.writeRelays, { strategia: 'tutti' })) {
        guidWritten.value = d.built.podcastGuid
        draft.value = draft.value ? { ...draft.value, card: signed } : draft.value
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  }

  /**
   * Looks for the missing episodes on other relays and, when found, sends the
   * very same signed events to the write relays — nothing is signed again.
   * Then prepares the feed once more.
   */
  async function searchElsewhere(rawPath: string, relays: string[]): Promise<void> {
    const d = draft.value
    if (!d || !pool || !identity.pubkey) return
    error.value = null
    busy.value = 'preparing'
    const wanted = new Set(d.lost.map((e) => e.id))
    let found = 0
    const failed: string[] = []
    try {
      const events = await requestAllPages(
        pool,
        relays,
        { kinds: [54], authors: [identity.pubkey] },
        { timeoutMs: 8000 },
      )
      const byGuid = new Map<string, NostrEvent>()
      for (const e of events) {
        const g = episodeGuid(e)
        const current = byGuid.get(g)
        if (wanted.has(g) && (!current || e.created_at > current.created_at)) byGuid.set(g, e)
      }
      for (const [g, e] of byGuid) {
        if (await extra.pubblica(e, config.value.writeRelays, { strategia: 'tutti' })) found++
        else failed.push(g)
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      busy.value = null
    }
    recovery.value = { found, restored: 0, failed }
    if (found) await prepare(rawPath)
  }

  /**
   * Puts the missing episodes back from the feed the site serves: a new kind 54
   * each, with the same GUID, date and file, so the apps see the episode they
   * already had. Then prepares the feed once more.
   */
  async function restoreFromPublished(rawPath: string): Promise<void> {
    const d = draft.value
    if (!d?.publishedXml || !identity.pubkey) return
    error.value = null
    busy.value = 'publishing'
    const wanted = new Set(d.lost.map((e) => e.id))
    let restored = 0
    const failed: string[] = []
    try {
      const read = await leggiFeedEsterno(d.publishedXml)
      if (read.bloccato) throw new Error(t('feed.errors.locked'))
      for (const item of read.episodi) {
        if (!item.guid || !wanted.has(item.guid)) continue
        const input = inputDaVoceDelFeed(item, markdownDaHtml)
        if (!input) {
          failed.push(item.titolo)
          continue
        }
        try {
          const template = podcastEpisodeDefinition.build(input, {
            pubkey: identity.pubkey,
            now: Math.floor(Date.now() / 1000),
          })
          const signed = await identity.firma(template)
          if (await extra.pubblica(signed, config.value.writeRelays, { strategia: 'tutti' })) {
            restored++
          } else failed.push(item.titolo)
        } catch {
          failed.push(item.titolo)
        }
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      busy.value = null
    }
    recovery.value = { found: 0, restored, failed }
    if (restored) await prepare(rawPath)
  }

  /** Reads the card and the root site, without building anything. */
  async function load(rawPath: string): Promise<void> {
    if (!pool || !identity.pubkey) return
    const pubkey = identity.pubkey
    try {
      const path = normalizeNsitePath(rawPath)
      const [c, siteNow] = await Promise.all([
        loadReplaceable(pool, sources.value, { kind: 10154, pubkey }, { timeoutMs: 8000 }),
        readSite(pubkey),
      ])
      const { manifest } = siteNow
      card.value = c
      site.value = siteNow.site
      feedPublished.value = !!manifest && !!nsiteHashFor(manifest, path)
    } catch {
      // Nothing to show: the panel stays on its defaults.
    }
  }

  /**
   * Writes the address the apps will use into the card (tag `feed`). A card
   * whose feed was never published takes its identity from that address too;
   * one already served somewhere keeps the identity it has, or gets it from
   * the next feed publication. When the relays could not say whether a feed
   * is published, the identity is left for that publication too.
   */
  async function saveAddress(rawPath: string, address: string): Promise<boolean> {
    error.value = null
    await load(rawPath)
    const c = card.value
    if (!c) {
      error.value = t('feed.errors.noCardYet')
      return false
    }
    busy.value = 'publishing'
    try {
      const neverPublished =
        !feedPublished.value && (site.value === 'none' || site.value === 'exists')
      const guid = neverPublished && address ? await podcastGuidPerUrl(address) : undefined
      const template = schedaModificata(
        c,
        { feedUrl: address, ...(guid ? { podcastGuid: guid } : {}) },
        Math.floor(Date.now() / 1000),
      )
      const signed = await identity.firma(template)
      const ok = await extra.pubblica(signed, config.value.writeRelays, { strategia: 'tutti' })
      if (ok) card.value = signed
      return ok
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
      return false
    } finally {
      busy.value = null
    }
  }

  return {
    gateway,
    nsiteRelay,
    destinations,
    busy,
    error,
    draft,
    check,
    uploadedTo,
    publisher,
    extra,
    recovery,
    guidWritten,
    card,
    cardAddress,
    feedPublished,
    noSiteConfirmed,
    load,
    saveAddress,
    url,
    prepare,
    publish,
    searchElsewhere,
    restoreFromPublished,
    verify,
  }
}
