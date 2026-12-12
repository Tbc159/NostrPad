import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { sorgentiDellAutore } from '../src/config/liste.js'
import { metadataDefinition } from '../src/kinds/definitions/metadata.js'
import { relayListDefinition } from '../src/kinds/definitions/relay-list.js'
import { createRelayPool, type RelayPool } from '../src/relays/pool.js'
import { publishEvent } from '../src/relays/publish.js'
import { loadReplaceable, loadTimeline } from '../src/relays/request.js'
import { avviaRelayFinto, type RelayFinto } from './helpers/fake-relay.js'

/**
 * Finding your own profile from a new device.
 *
 * A new device starts from the default relays, and the profile is usually
 * somewhere else — on the user's own relay. What leads there is the key's
 * relay list (kind 10002), which the indexers keep: the profile has to be
 * looked for on the relays that list names, not only on this device's.
 */

describe('where to look for the key’s own events', () => {
  const config = {
    readRelays: ['wss://read.example', 'wss://both.example/'],
    writeRelays: ['wss://both.example'],
    indexerRelays: ['wss://indexer.example'],
  }

  it('asks the published write relays first, then this device, then the indexers', () => {
    const fonti = sorgentiDellAutore(config, [
      { url: 'wss://mine.example', lettura: true, scrittura: true },
      { url: 'wss://inbox.example', lettura: true, scrittura: false },
    ])
    expect(fonti).toEqual([
      'wss://mine.example',
      'wss://both.example',
      'wss://read.example',
      'wss://inbox.example',
      'wss://indexer.example',
    ])
  })

  it('still includes the indexers when no list has been published', () => {
    expect(sorgentiDellAutore(config)).toContain('wss://indexer.example')
  })
})

describe('the profile from a new device', () => {
  const chiave = generateSecretKey()
  const pubkey = getPublicKey(chiave)
  const ctx = { pubkey, now: Math.floor(Date.now() / 1000) }

  let pool: RelayPool
  /** One of the defaults: it has never seen this key. */
  let predefinito: RelayFinto
  /** Keeps the key's relay list, as purplepag.es does. */
  let indicizzatore: RelayFinto
  /** The user's own relay: the only one with the profile. */
  let personale: RelayFinto

  beforeAll(async () => {
    pool = createRelayPool()
    ;[predefinito, indicizzatore, personale] = await Promise.all([
      avviaRelayFinto(),
      avviaRelayFinto(),
      avviaRelayFinto(),
    ])
    const lista = finalizeEvent(
      relayListDefinition.build(
        { relays: [{ url: personale.url, lettura: true, scrittura: true }] },
        ctx,
      ),
      chiave,
    )
    const profilo = finalizeEvent(
      metadataDefinition.build({ name: 'pietra', about: 'solo sul mio relay' }, ctx),
      chiave,
    )
    expect((await publishEvent(pool, [indicizzatore.url], lista)).riuscita).toBe(true)
    expect((await publishEvent(pool, [personale.url], profilo)).riuscita).toBe(true)
  })

  afterAll(async () => {
    pool.close()
    await Promise.all([predefinito.chiudi(), indicizzatore.chiudi(), personale.chiudi()])
  })

  it('is not on the default relays alone', async () => {
    const trovato = await loadReplaceable(
      pool,
      [predefinito.url],
      { kind: 0, pubkey },
      { timeoutMs: 3000 },
    )
    expect(trovato).toBeNull()
  })

  it('is found through the relay list the indexer keeps', async () => {
    const dispositivoNuovo = {
      readRelays: [predefinito.url],
      writeRelays: [predefinito.url],
      indexerRelays: [indicizzatore.url],
    }
    // What the client does at login: the key's lists, from the indexers too.
    const liste = await loadTimeline(
      pool,
      [indicizzatore.url, predefinito.url],
      { kinds: [10002], authors: [pubkey] },
      { timeoutMs: 3000 },
    )
    const pubblicati = liste[0] ? relayListDefinition.parse(liste[0]).relays : []

    const trovato = await loadReplaceable(
      pool,
      sorgentiDellAutore(dispositivoNuovo, pubblicati),
      { kind: 0, pubkey },
      { timeoutMs: 3000 },
    )
    expect(trovato).not.toBeNull()
    expect(metadataDefinition.parse(trovato!).name).toBe('pietra')
  })
})
