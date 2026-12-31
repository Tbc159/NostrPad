import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { afterEach, describe, expect, it } from 'vitest'

import { createRelayPool, type RelayPool } from '../src/relays/pool.js'
import {
  certaintyOf,
  loadReplaceable,
  readReplaceable,
  type CheckedRead,
} from '../src/relays/request.js'
import { avviaRelayFinto, type ModoRelay, type RelayFinto } from './helpers/fake-relay.js'

/**
 * «There is no site» and «nobody answered» must not look the same: on the
 * first a new manifest is signed, and on the second it would erase the site a
 * slow relay was holding.
 */

const key = generateSecretKey()
const pubkey = getPublicKey(key)
const site = (created_at: number) =>
  finalizeEvent(
    { kind: 15128, content: '', tags: [['path', '/index.html', 'a'.repeat(64)]], created_at },
    key,
  )
const OFF = 'ws://127.0.0.1:1'
const LIMIT = 700

describe('readReplaceable', () => {
  let pool: RelayPool
  const open: RelayFinto[] = []
  const relay = async (mode: ModoRelay, ...events: ReturnType<typeof site>[]): Promise<string> => {
    const r = await avviaRelayFinto(mode)
    r.eventi.push(...events)
    open.push(r)
    return r.url
  }
  const read = (relays: string[]) => {
    pool = createRelayPool()
    return readReplaceable(pool, relays, { kind: 15128, pubkey }, { timeoutMs: LIMIT })
  }

  afterEach(async () => {
    pool.close()
    await Promise.all(open.splice(0).map((r) => r.chiudi()))
  })

  it('is sure there is none only when every relay said so', async () => {
    const [a, b] = [await relay({ tipo: 'accetta' }), await relay({ tipo: 'accetta' })]
    const all = await read([a, b])
    expect(all).toEqual({ event: null, answered: expect.arrayContaining([a, b]), silent: [] })
    expect(certaintyOf(all, a)).toBe('none')
  })

  it('names the relay that is off, instead of saying there is none', async () => {
    const a = await relay({ tipo: 'accetta' })
    const r = await read([a, OFF])
    expect(r).toEqual({ event: null, answered: [a], silent: [OFF] })
    expect(certaintyOf(r, a)).toBe('unsure')
    expect(certaintyOf(r, OFF)).toBe('unknown')
  })

  it('counts as silent a relay slower than the limit, one with no EOSE and one that closes', async () => {
    const slow = await relay({ tipo: 'lento', dopo: LIMIT * 3 }, site(10))
    const closes = await relay({ tipo: 'chiude', messaggio: 'restricted: no' })
    const politely = await relay({ tipo: 'chiude', messaggio: '' })
    const noEnd = await relay({ tipo: 'lento', dopo: 0, eose: false })
    const r = await read([slow, closes, politely, noEnd])
    expect(r.answered).toEqual([])
    expect(r.silent.sort()).toEqual([slow, closes, politely, noEnd].sort())
    expect(certaintyOf(r)).toBe('unknown')
  })

  it('keeps the newest version across the relays', async () => {
    const newest = site(20)
    const r = await read([
      await relay({ tipo: 'accetta' }, site(10)),
      await relay({ tipo: 'lento', dopo: 200 }, newest),
    ])
    expect(r.event?.id).toBe(newest.id)
    expect(certaintyOf(r)).toBe('exists')
  })

  it('does not trust a version found elsewhere when the reference relay is silent', () => {
    const r: CheckedRead = { event: site(10), answered: ['wss://a'], silent: ['wss://gw/'] }
    expect(certaintyOf(r, 'wss://GW')).toBe('unknown')
    expect(certaintyOf(r, 'wss://a')).toBe('exists')
  })
})

describe('loadReplaceable at the deadline', () => {
  it('returns what has arrived instead of nothing', async () => {
    const pool = createRelayPool()
    const event = site(10)
    const r = await avviaRelayFinto({ tipo: 'lento', dopo: 50, eose: false })
    r.eventi.push(event)
    const found = await loadReplaceable(
      pool,
      [r.url],
      { kind: 15128, pubkey },
      { timeoutMs: LIMIT },
    )
    expect(found?.id).toBe(event.id)
    pool.close()
    await r.chiudi()
  })
})
