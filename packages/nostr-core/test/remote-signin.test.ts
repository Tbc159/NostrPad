import { NostrConnectProvider, PrivateKeySigner } from 'applesauce-signers'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createRelayPool, type RelayPool } from '../src/relays/pool.js'
import {
  invitoNostrConnect,
  pubblicaAlPrimo,
  riprendiSessioneRemota,
  type SessioneRemota,
} from '../src/signers/connect.js'
import { avviaRelayFinto, type RelayFinto } from './helpers/fake-relay.js'

/**
 * Signing in with a remote signer through the QR code, for real: the app
 * makes a `nostrconnect://` address, a stand-in for Amber answers it over an
 * in-process relay, and the app signs with the user's key without ever
 * holding it.
 */

const chiaveUtente = generateSecretKey()
const pubkeyUtente = getPublicKey(chiaveUtente)

let relay: RelayFinto
let poolApp: RelayPool
let poolAmber: RelayPool
let amber: NostrConnectProvider | null = null

beforeAll(async () => {
  relay = await avviaRelayFinto({ tipo: 'accetta' })
  poolApp = createRelayPool()
  poolAmber = createRelayPool()
})

afterAll(async () => {
  await amber?.stop().catch(() => {})
  poolApp.close()
  poolAmber.close()
  await relay.chiudi()
})

/** What Amber does when it scans the code: it answers the address, as the user's key. */
async function scansiona(uri: string, relays: string[] = [relay.url]): Promise<void> {
  await amber?.stop().catch(() => {})
  amber = new NostrConnectProvider({
    // Like the real app, it does not hold its answers back for a slow relay.
    subscriptionMethod: poolAmber.subscription.bind(poolAmber),
    publishMethod: pubblicaAlPrimo(poolAmber),
    relays,
    signer: new PrivateKeySigner(generateSecretKey()),
    upstream: {
      getPublicKey: () => Promise.resolve(pubkeyUtente),
      signEvent: (t) => Promise.resolve(finalizeEvent(t, chiaveUtente)),
    },
  })
  await amber.start(uri)
}

describe('sign-in with a remote signer (QR code)', () => {
  let sessione: SessioneRemota

  it('makes a nostrconnect address with the relay, the app name and the permissions', () => {
    const invito = invitoNostrConnect({
      pool: poolApp,
      relays: [relay.url],
      nome: 'NostrPad',
      kinds: [1],
    })
    expect(invito.uri.startsWith('nostrconnect://')).toBe(true)
    const u = new URL(invito.uri)
    expect(u.searchParams.getAll('relay')).toContain(relay.url)
    expect(u.searchParams.get('name')).toBe('NostrPad')
    expect(u.searchParams.get('secret')).toBeTruthy()
    expect(u.searchParams.get('perms')).toContain('sign_event:1')
    void invito.annulla()
  })

  it('learns the user key once the signer scans it, and signs as that key', async () => {
    const invito = invitoNostrConnect({
      pool: poolApp,
      relays: [relay.url],
      nome: 'NostrPad',
      kinds: [1],
    })
    const attesa = invito.attendi()
    await scansiona(invito.uri)
    sessione = await attesa
    expect(sessione.autore).toBe(pubkeyUtente)

    const firmato = await sessione.firma({
      kind: 1,
      content: 'ciao',
      tags: [],
      created_at: 1_800_000_000,
    })
    expect(firmato.pubkey).toBe(pubkeyUtente)
    expect(verifyEvent(firmato)).toBe(true)
  }, 20_000)

  it('picks the saved session up again without scanning', async () => {
    const salvata = sessione.sessione()
    expect(salvata.startsWith('nbunksec')).toBe(true)
    await sessione.chiudi()

    const ripresa = riprendiSessioneRemota({
      pool: poolApp,
      sessione: salvata,
      autore: pubkeyUtente,
    })
    const firmato = await ripresa.firma({
      kind: 1,
      content: 'di nuovo',
      tags: [],
      created_at: 1_800_000_001,
    })
    expect(firmato.pubkey).toBe(pubkeyUtente)
    expect(verifyEvent(firmato)).toBe(true)
    await ripresa.chiudi()
  }, 20_000)
})

describe('a meeting relay that is down', () => {
  /** Takes the connection and the requests, never confirms a message: like a relay that hangs. */
  let appeso: RelayFinto

  beforeAll(async () => {
    appeso = await avviaRelayFinto({ tipo: 'muto' })
  })
  afterAll(async () => {
    await appeso.chiudi()
  })

  it('does not hold the sign-in or the signatures back', async () => {
    const inizio = Date.now()
    const invito = invitoNostrConnect({
      pool: poolApp,
      relays: [appeso.url, relay.url],
      nome: 'NostrPad',
      kinds: [1],
    })
    let risposto = false
    const attesa = invito.attendi(undefined, () => (risposto = true))
    await scansiona(invito.uri, [appeso.url, relay.url])
    const sessione = await attesa
    expect(risposto).toBe(true)
    expect(sessione.autore).toBe(pubkeyUtente)

    const firmato = await sessione.firma({
      kind: 1,
      content: 'senza aspettare il relay appeso',
      tags: [],
      created_at: 1_800_000_002,
    })
    expect(verifyEvent(firmato)).toBe(true)
    // Waiting for the hung relay would take half a minute per message.
    expect(Date.now() - inizio).toBeLessThan(6_000)
    await sessione.chiudi()
  }, 20_000)
})
