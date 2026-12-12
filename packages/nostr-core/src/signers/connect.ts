import { NostrConnectSigner, PrivateKeySigner, type NostrPool } from 'applesauce-signers'

import { plainEventTemplate } from '../identity/keys.js'
import type { EventTemplate, NostrEvent } from '../kinds/types.js'

/**
 * Signing in with a remote signer (NIP-46): Amber on a phone, or any
 * `bunker://` service.
 *
 * Two ways in. **The QR code**: the client makes a `nostrconnect://` address
 * with a session key of its own and a secret, shows it, and the signer app
 * scans it and answers on the relays named in it. **A bunker address**: the
 * signer gives a `bunker://` URI and the client connects to it.
 *
 * Either way the user's key never comes here: every signature is asked to the
 * signer, which approves it. What stays in the browser is the **session**
 * (`nbunksec`): the session key and the signer's address. It is not the
 * user's key and cannot sign by itself, but whoever had it could ask the
 * signer in the user's place — a credential, to be kept like one.
 */

/** A connected remote signer. */
export interface SessioneRemota {
  /** The user's public key, as the signer declared it. */
  autore: string
  /** The session to keep, to reconnect after a reload without scanning again. */
  sessione(): string
  /** Signs exactly the template it receives. */
  firma(template: EventTemplate): Promise<NostrEvent>
  /** NIP-44 to a pubkey, through the signer: the encrypted drafts use it to oneself. */
  nip44: {
    encrypt(pubkey: string, testo: string): Promise<string>
    decrypt(pubkey: string, cifrato: string): Promise<string>
  }
  chiudi(): Promise<void>
}

/** A `nostrconnect://` invitation, waiting for the signer to scan it. */
export interface InvitoConnessione {
  /** The address to show as a QR code, or to open on the same phone. */
  uri: string
  /** Resolves once the signer has answered and declared the user's key. */
  attendi(abort?: AbortSignal): Promise<SessioneRemota>
  annulla(): Promise<void>
}

/** What a sign-in asks of the signer: signing the kinds the app publishes, NIP-44 for the drafts. */
export function permessiAccesso(kinds: readonly number[]): string[] {
  return [
    ...NostrConnectSigner.buildSigningPermissions([...kinds]),
    'nip44_encrypt',
    'nip44_decrypt',
  ]
}

function sessioneDa(signer: NostrConnectSigner, autore: string): SessioneRemota {
  return {
    autore,
    sessione: () => signer.getNbunksec(),
    // Flattened before leaving: the template may come from a reactive object.
    firma: (template) => signer.signEvent(plainEventTemplate(template)),
    nip44: {
      encrypt: (pubkey, testo) => {
        if (!signer.nip44) throw new Error('NIP-44 not available')
        return signer.nip44.encrypt(pubkey, testo)
      },
      decrypt: (pubkey, cifrato) => {
        if (!signer.nip44) throw new Error('NIP-44 not available')
        return signer.nip44.decrypt(pubkey, cifrato)
      },
    },
    chiudi: () => signer.close(),
  }
}

/**
 * The QR code's address: a fresh session key, a secret, the relays the signer
 * will answer on, and the app's name so the signer can say who is asking.
 */
export function invitoNostrConnect(opzioni: {
  pool: NostrPool
  relays: readonly string[]
  nome: string
  url?: string
  immagine?: string
  kinds: readonly number[]
}): InvitoConnessione {
  if (opzioni.relays.length === 0) {
    throw new Error('A NIP-46 invitation needs at least one relay.')
  }
  const signer = new NostrConnectSigner({ pool: opzioni.pool, relays: [...opzioni.relays] })
  const uri = signer.getNostrConnectURI({
    name: opzioni.nome,
    ...(opzioni.url ? { url: opzioni.url } : {}),
    ...(opzioni.immagine ? { image: opzioni.immagine } : {}),
    permissions: permessiAccesso(opzioni.kinds),
  })
  return {
    uri,
    async attendi(abort) {
      await signer.waitForSigner(abort)
      const autore = await signer.getPublicKey()
      return sessioneDa(signer, autore)
    },
    annulla: () => signer.close(),
  }
}

/** Connects to a `bunker://` address given by the signer. */
export async function collegaBunker(opzioni: {
  pool: NostrPool
  uri: string
  kinds: readonly number[]
}): Promise<SessioneRemota> {
  const signer = await NostrConnectSigner.fromBunkerURI(opzioni.uri.trim(), {
    pool: opzioni.pool,
    permissions: permessiAccesso(opzioni.kinds),
  })
  try {
    return sessioneDa(signer, await signer.getPublicKey())
  } catch (e) {
    await signer.close().catch(() => {})
    throw e
  }
}

const daEsadecimale = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/.{2}/g) ?? [], (b) => Number.parseInt(b, 16))

/**
 * Picks a saved session up again, without a new `connect` request: the
 * signer authorised this session key when it scanned the code, and asking
 * again would make Amber prompt at every page load. Nothing is sent until the
 * first signature.
 */
export function riprendiSessioneRemota(opzioni: {
  pool: NostrPool
  sessione: string
  autore: string
}): SessioneRemota {
  const { remote, clientKey, relays, bunkerSecret } = NostrConnectSigner.parseNbunksec(
    opzioni.sessione,
  )
  const signer = new NostrConnectSigner({
    pool: opzioni.pool,
    relays,
    remote,
    pubkey: opzioni.autore,
    signer: new PrivateKeySigner(daEsadecimale(clientKey)),
    ...(bunkerSecret ? { bunkerSecret } : {}),
  })
  signer.isConnected = true
  void signer.open()
  return sessioneDa(signer, opzioni.autore)
}
