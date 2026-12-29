import {
  decryptSecretKey,
  encryptSecretKey,
  parsePublicKeyInput,
  parseSecretKeyInput,
  plainEventTemplate,
  selfCipher,
  publicKeyFrom,
  perLaFirma,
  riprendiSessioneRemota,
  signWithSecretKey,
  toNpub,
  wipeSecretKey,
  type CifrarioNip44,
  type EventTemplate,
  type NostrEvent,
  type SecretKey,
  type SessioneRemota,
} from '@nmc/nostr-core'
import { defineStore } from 'pinia'

import { entroIlTempo } from '~/utils/attesa'

/**
 * The user's identity and the signing of the events.
 *
 * Four modes, in decreasing order of security:
 *
 *   - `nip07`     a browser extension. The key never enters our code: we pass
 *                 it the event and it comes back signed.
 *   - `nip46`     a remote signer — Amber on a phone, a bunker — reached
 *                 over relays. The key stays on the other device; only the
 *                 session, which can just ask, is kept here.
 *   - `readonly`  an npub alone. Everything can be read, nothing published.
 *   - `locale`    a private key pasted by the user. NIP-49-encrypted before
 *                 being written, but it remains the most exposed mode: anyone
 *                 with access to the browser who knows the password holds the
 *                 identity for ever, with no possibility of revocation.
 *
 * A NON-NEGOTIABLE RULE: the decrypted key does not enter the store's state.
 * It lives in a module variable, hence it is not reactive, does not end up in
 * the devtools and above all cannot be serialised into Nuxt's SSR payload,
 * which would be written in the clear into the HTML.
 */

let chiaveInMemoria: SecretKey | null = null
/**
 * The connected remote signer (NIP-46), outside the reactive state for the
 * same reason as the key: its session is a credential.
 */
let sessioneRemota: SessioneRemota | null = null

/**
 * How long a request to the remote signer may wait for its answer. Long
 * enough to unlock the phone and read what is asked; short enough that a
 * request lost on the way does not hold the page for ever.
 */
const ATTESA_FIRMATARIO_MS = 120_000

/** The longest a page waits for the layout to restore the identity. */
const ATTESA_RIPRISTINO_MS = 3000

const CHIAVE_STORAGE = 'nmc.identita'
/** Every identity used in this browser, the active one included. */
const CHIAVE_SALVATE = 'nmc.identita-salvate'

export type ModoAccesso = 'nip07' | 'nip46' | 'locale' | 'readonly'

interface IdentitaPersistita {
  modo: ModoAccesso
  pubkey: string
  /** For the `locale` mode alone: the NIP-49-encrypted key. Never the plain one. */
  chiaveCifrata?: string
  /**
   * For the `nip46` mode alone: the session with the remote signer
   * (`nbunksec`). Not the user's key — it can only *ask* the signer, which
   * approves each signature — but a credential all the same.
   */
  sessione?: string
}

/**
 * An identity kept in this browser, to switch to without logging in again.
 *
 * Same rule as the active one: a local key is stored encrypted only, and
 * switching to it leaves it locked until its password is given.
 */
export interface IdentitaSalvata extends IdentitaPersistita {
  /** A name to tell them apart: a dedicated key is named after its show. */
  etichetta?: string
  /**
   * The name in its profile (kind 0), as last read in this browser: the
   * switcher shows it while another identity is active.
   */
  nomeProfilo?: string
}

/** The signer NIP-07 extensions expose on `window.nostr`. */
interface Nip07 {
  getPublicKey(): Promise<string>
  signEvent(event: EventTemplate): Promise<NostrEvent>
  getRelays?(): Promise<Record<string, { read: boolean; write: boolean }>>
  /**
   * NIP-44 encryption, which NIP-37 uses for the drafts.
   *
   * Optional: not every extension exposes it, and calling it without checking
   * that it is there would produce an unreadable error instead of a message
   * that says what to do.
   */
  nip44?: {
    encrypt(pubkey: string, plaintext: string): Promise<string>
    decrypt(pubkey: string, ciphertext: string): Promise<string>
  }
}

declare global {
  interface Window {
    nostr?: Nip07
  }
}

function leggiPersistito(): IdentitaPersistita | null {
  if (!import.meta.client) return null
  try {
    const grezzo = localStorage.getItem(CHIAVE_STORAGE)
    return grezzo ? (JSON.parse(grezzo) as IdentitaPersistita) : null
  } catch {
    // Storage disabled or data corrupted: we start again unauthenticated
    // instead of preventing the application from starting.
    return null
  }
}

function leggiSalvate(): IdentitaSalvata[] {
  if (!import.meta.client) return []
  try {
    const grezzo = localStorage.getItem(CHIAVE_SALVATE)
    const dati: unknown = grezzo ? JSON.parse(grezzo) : []
    return Array.isArray(dati)
      ? dati.filter(
          (d): d is IdentitaSalvata =>
            typeof d?.pubkey === 'string' &&
            ['nip07', 'nip46', 'locale', 'readonly'].includes(d?.modo),
        )
      : []
  } catch {
    return []
  }
}

function scriviSalvate(salvate: IdentitaSalvata[]): void {
  if (!import.meta.client) return
  try {
    localStorage.setItem(CHIAVE_SALVATE, JSON.stringify(salvate))
  } catch {
    // Storage denied: the list holds for this session.
  }
}

function scriviPersistito(dati: IdentitaPersistita | null): void {
  if (!import.meta.client) return
  try {
    if (dati) localStorage.setItem(CHIAVE_STORAGE, JSON.stringify(dati))
    else localStorage.removeItem(CHIAVE_STORAGE)
  } catch {
    // Private mode or quota exhausted: the session stays valid in memory.
  }
}

export const useIdentity = defineStore('identity', () => {
  const { t } = useI18n()
  const pool = import.meta.client ? useRelayPool() : null
  const modo = ref<ModoAccesso | null>(null)
  /** For the `nip46` mode: the saved session, to reconnect lazily at the first signature. */
  let sessioneSalvata: string | null = null
  const pubkey = ref<string | null>(null)
  /** For the local mode alone: there is an encrypted key to unlock. */
  const chiaveCifrata = ref<string | null>(null)
  /** True when the local key has been decrypted and signing is possible. */
  const sbloccato = ref(false)
  /** The identities kept in this browser, to switch between. */
  const salvate = ref<IdentitaSalvata[]>([])

  /** Adds an identity to the saved ones, or refreshes it; its label and name survive. */
  function ricorda(voce: IdentitaSalvata): void {
    const prima = salvate.value.find((s) => s.pubkey === voce.pubkey)
    const etichetta = voce.etichetta ?? prima?.etichetta
    const nomeProfilo = voce.nomeProfilo ?? prima?.nomeProfilo
    const aggiornata: IdentitaSalvata = {
      ...voce,
      ...(etichetta ? { etichetta } : {}),
      ...(nomeProfilo ? { nomeProfilo } : {}),
    }
    salvate.value = prima
      ? salvate.value.map((s) => (s.pubkey === voce.pubkey ? aggiornata : s))
      : [...salvate.value, aggiornata]
    scriviSalvate(salvate.value)
  }

  /** Activates an identity, closing the previous one's key first. */
  function attiva(voce: IdentitaPersistita, sbloccata: boolean): void {
    blocca()
    chiudiRemota()
    modo.value = voce.modo
    pubkey.value = voce.pubkey
    chiaveCifrata.value = voce.chiaveCifrata ?? null
    sessioneSalvata = voce.sessione ?? null
    sbloccato.value = sbloccata
    scriviPersistito({
      modo: voce.modo,
      pubkey: voce.pubkey,
      ...(voce.chiaveCifrata ? { chiaveCifrata: voce.chiaveCifrata } : {}),
      ...(voce.sessione ? { sessione: voce.sessione } : {}),
    })
  }

  /** Closes the connection to a remote signer, if one is open. */
  function chiudiRemota(): void {
    void sessioneRemota?.chiudi().catch(() => {})
    sessioneRemota = null
  }

  /**
   * Requests sent to the remote signer and not answered yet. While there is
   * one, the layout says what the page is waiting for: the approval on the
   * phone or the bunker, not the network.
   */
  const richiesteRemote = ref(0)
  const inAttesaFirmatario = computed(() => richiesteRemote.value > 0)

  /**
   * One request to the remote signer, with a time limit.
   *
   * The NIP-46 library waits for the answer for ever: a request the signer
   * never receives — because it is not listening on the meeting relays, or
   * the session is stale — would leave the page spinning with no outcome.
   * Past the limit the request fails with a message that says what to do, and
   * the session is closed, so the next attempt opens it again from scratch.
   */
  async function conFirmatario<T>(op: (s: SessioneRemota) => Promise<T>): Promise<T> {
    const sessione = remota()
    richiesteRemote.value += 1
    try {
      return await entroIlTempo(op(sessione), ATTESA_FIRMATARIO_MS, () => {
        if (sessioneRemota === sessione) chiudiRemota()
        return new Error(t('identity.remoteTimeout', { s: ATTESA_FIRMATARIO_MS / 1000 }))
      })
    } finally {
      richiesteRemote.value -= 1
    }
  }

  /** The remote signer, reconnected from the saved session when needed. */
  function remota(): SessioneRemota {
    if (sessioneRemota) return sessioneRemota
    if (!sessioneSalvata || !pubkey.value || !pool) throw new Error(t('identity.remoteGone'))
    sessioneRemota = riprendiSessioneRemota({
      pool,
      sessione: sessioneSalvata,
      autore: pubkey.value,
    })
    return sessioneRemota
  }

  const autenticato = computed(() => pubkey.value !== null)
  const npub = computed(() => (pubkey.value ? toNpub(pubkey.value) : null))

  /** Whether signing and publishing are possible in this state. */
  /**
   * Whether this identity can sign. A local key counts even while locked: the
   * signature asks for its password on the spot (see `firma`), so a form can
   * be filled in and published without leaving the page — leaving it is what
   * used to lose the work.
   */
  const puoFirmare = computed(
    () => modo.value === 'nip07' || modo.value === 'nip46' || modo.value === 'locale',
  )

  /** A local key saved here but not unlocked yet: its password will be asked. */
  const bloccata = computed(() => modo.value === 'locale' && !sbloccato.value)

  /** Why signing is not possible, to be shown in the UI. */
  const motivoNonFirmabile = computed(() => {
    if (!autenticato.value) return t('identity.signInFirst')
    if (modo.value === 'readonly') return t('identity.readOnly')
    return null
  })

  /*
   * Asking for the password where the user is. The store cannot draw a
   * dialog: the app registers the function that opens one (UnlockDialog), and
   * the signature waits for it.
   */
  let richiestaSblocco: (() => Promise<boolean>) | null = null
  function impostaRichiestaSblocco(fn: (() => Promise<boolean>) | null): void {
    richiestaSblocco = fn
  }
  /** Unlocks the key through the dialog if needed; false when the user gives up. */
  async function assicuraSblocco(): Promise<boolean> {
    if (!bloccata.value) return true
    if (!richiestaSblocco) return false
    return (await richiestaSblocco()) && sbloccato.value
  }

  /**
   * Whether `window.nostr` is there.
   *
   * It is a `ref` and not a `computed` because it has no reactive
   * dependencies: a computed would evaluate it once only, on the first access,
   * and would stay stuck there. Extensions inject `window.nostr`
   * asynchronously and can arrive **after** the application has started,
   * leaving the user in front of a «no extension detected» that a reload
   * contradicts.
   */
  const estensioneDisponibile = ref(false)

  /** Checks again whether the extension is there. */
  function rilevaEstensione(): boolean {
    if (!import.meta.client) return false
    estensioneDisponibile.value = typeof window.nostr !== 'undefined'
    return estensioneDisponibile.value
  }

  /*
   * The moment the saved identity has been read back.
   *
   * The layouts restore it in their `onMounted`, and Vue mounts the children
   * first: a page that looks at the identity in its own `onMounted` finds
   * none yet, on every direct load or reload of its address. Whoever needs it
   * at start-up waits for this instead of concluding there is nobody.
   */
  let risolviRipristino: () => void = () => {}
  const ripristinata = new Promise<void>((risolvi) => {
    risolviRipristino = risolvi
  })
  /**
   * On the server there is nothing to restore. In the browser a page outside
   * the layouts would wait for ever, so after a few seconds it goes on with
   * what there is.
   */
  function attendiRipristino(): Promise<void> {
    if (!import.meta.client) return Promise.resolve()
    return Promise.race([
      ripristinata,
      new Promise<void>((risolvi) => setTimeout(risolvi, ATTESA_RIPRISTINO_MS)),
    ])
  }

  /** Reloads the saved state. To be called at start-up, on the client side. */
  function ripristina(): void {
    try {
      leggiStatoSalvato()
    } finally {
      risolviRipristino()
    }
  }

  function leggiStatoSalvato(): void {
    // A couple of checks close together cover the extensions that inject
    // themselves just after the page has loaded.
    if (!rilevaEstensione() && import.meta.client) {
      for (const ritardo of [150, 600, 1500]) setTimeout(rilevaEstensione, ritardo)
    }

    salvate.value = leggiSalvate()
    const salvato = leggiPersistito()
    if (!salvato) return
    modo.value = salvato.modo
    pubkey.value = salvato.pubkey
    chiaveCifrata.value = salvato.chiaveCifrata ?? null
    sessioneSalvata = salvato.sessione ?? null
    // The local key stays locked: the password is never remembered.
    sbloccato.value = salvato.modo === 'nip07' || salvato.modo === 'nip46'
    // An identity from before the list existed joins it.
    if (!salvate.value.some((s) => s.pubkey === salvato.pubkey)) ricorda(salvato)
  }

  async function accediConEstensione(): Promise<void> {
    if (!import.meta.client || !window.nostr) {
      throw new Error(t('identity.noExtension'))
    }
    const pk = await window.nostr.getPublicKey()
    attiva({ modo: 'nip07', pubkey: pk }, true)
    ricorda({ modo: 'nip07', pubkey: pk })
  }

  /**
   * Logging in with a remote signer, once it has answered (QR code or bunker
   * address): its session is kept, so the next page load reconnects without
   * scanning again.
   */
  function accediConFirmatarioRemoto(s: SessioneRemota): void {
    const voce: IdentitaPersistita = { modo: 'nip46', pubkey: s.autore, sessione: s.sessione() }
    attiva(voce, true)
    sessioneRemota = s
    ricorda(voce)
  }

  function accediSolaLettura(input: string): void {
    const pk = parsePublicKeyInput(input)
    attiva({ modo: 'readonly', pubkey: pk }, false)
    ricorda({ modo: 'readonly', pubkey: pk })
  }

  /**
   * Logging in with a private key.
   *
   * The key is encrypted with the password before it touches the storage; the
   * plain version stays in memory alone and vanishes at the end of the session.
   */
  function accediConChiave(input: string, password: string, etichetta?: string): void {
    const sk = parseSecretKeyInput(input)
    const cifrata = encryptSecretKey(sk, password)
    const pk = publicKeyFrom(sk)

    attiva({ modo: 'locale', pubkey: pk, chiaveCifrata: cifrata }, true)
    chiaveInMemoria = sk
    ricorda({
      modo: 'locale',
      pubkey: pk,
      chiaveCifrata: cifrata,
      ...(etichetta ? { etichetta } : {}),
    })
  }

  /**
   * Switches to a saved identity.
   *
   * The key in use is closed first: one decrypted key at a time, never two. A
   * local key arrives locked, and an extension has to still be signing as the
   * identity that was saved — extensions switch accounts on their own, and
   * signing as somebody else than the name on screen is what must not happen.
   */
  async function cambiaIdentita(pk: string): Promise<void> {
    const voce = salvate.value.find((s) => s.pubkey === pk)
    if (!voce) throw new Error(t('identity.notSaved'))
    if (voce.modo === 'nip07') {
      if (!import.meta.client || !window.nostr) {
        throw new Error(t('identity.extensionGone'))
      }
      if ((await window.nostr.getPublicKey()) !== pk) {
        throw new Error(t('identity.extensionOtherKey'))
      }
    }
    attiva(voce, voce.modo === 'nip07' || voce.modo === 'nip46')
  }

  /** Forgets a saved identity; forgetting the active one logs out of it. */
  function dimentica(pk: string): void {
    if (pk === pubkey.value) {
      esci()
      return
    }
    salvate.value = salvate.value.filter((s) => s.pubkey !== pk)
    scriviSalvate(salvate.value)
  }

  /** Names a saved identity, e.g. after the show its dedicated key carries. */
  function rinomina(pk: string, etichetta: string): void {
    salvate.value = salvate.value.map((s) => {
      if (s.pubkey !== pk) return s
      const { etichetta: _vecchia, ...resto } = s
      return etichetta.trim() ? { ...resto, etichetta: etichetta.trim() } : resto
    })
    scriviSalvate(salvate.value)
  }

  /**
   * Keeps the name a saved identity's profile has, read from the relays; null
   * when the profile has none. Nothing is written when it has not changed.
   */
  function ricordaNomeProfilo(pk: string, nome: string | null): void {
    const aggiornate = conNomeProfilo(salvate.value, pk, nome)
    if (aggiornate === salvate.value) return
    salvate.value = aggiornate
    scriviSalvate(aggiornate)
  }

  /** Unlocks an already saved, encrypted key. */
  function sblocca(password: string): void {
    if (!chiaveCifrata.value) throw new Error(t('identity.nothingToUnlock'))
    let sk: ReturnType<typeof decryptSecretKey>
    try {
      sk = decryptSecretKey(chiaveCifrata.value, password)
    } catch {
      throw new Error(t('identity.wrongPassword'))
    }

    // When the saved key does not match the expected pubkey something is
    // wrong: better to stop than to sign with an identity other than the one
    // shown in the interface.
    const pk = publicKeyFrom(sk)
    if (pubkey.value && pk !== pubkey.value) {
      wipeSecretKey(sk)
      throw new Error(t('identity.keyMismatch'))
    }

    chiaveInMemoria = sk
    sbloccato.value = true
  }

  /** Locks the key again without logging out of the account. */
  function blocca(): void {
    if (chiaveInMemoria) wipeSecretKey(chiaveInMemoria)
    chiaveInMemoria = null
    sbloccato.value = false
  }

  /** Logs out of the active identity and forgets it in this browser; the others stay. */
  function esci(): void {
    const uscente = pubkey.value
    blocca()
    chiudiRemota()
    sessioneSalvata = null
    modo.value = null
    pubkey.value = null
    chiaveCifrata.value = null
    scriviPersistito(null)
    salvate.value = salvate.value.filter((s) => s.pubkey !== uscente)
    scriviSalvate(salvate.value)
  }

  /**
   * The NIP-44 cipher to yourself, for the drafts (NIP-37).
   *
   * `null` when it is not available, with three distinct causes the interface
   * has to be able to tell apart: read-only, a locked key, or an extension
   * that does not expose NIP-44. See `motivoNonCifrabile`.
   */
  const cifrario = computed<CifrarioNip44 | null>(() => {
    if (modo.value === 'nip07') {
      if (!import.meta.client || !window.nostr?.nip44 || !pubkey.value) return null
      const nip44 = window.nostr.nip44
      const pk = pubkey.value
      // To yourself: in NIP-44 the conversation key is derived from a private
      // and a public key, and using your own gives you a channel with
      // yourself.
      return {
        encrypt: (testo) => nip44.encrypt(pk, testo),
        decrypt: (cifrato) => nip44.decrypt(pk, cifrato),
      }
    }

    if (modo.value === 'locale' && sbloccato.value && chiaveInMemoria) {
      return selfCipher(chiaveInMemoria)
    }

    // The remote signer encrypts to its own key: each operation is a request
    // it may ask the user to approve.
    if (modo.value === 'nip46' && pubkey.value) {
      const pk = pubkey.value
      return {
        encrypt: (testo) => conFirmatario((r) => r.nip44.encrypt(pk, testo)),
        decrypt: (cifrato) => conFirmatario((r) => r.nip44.decrypt(pk, cifrato)),
      }
    }

    return null
  })

  /** Why the encrypted drafts cannot be used, to be shown in the UI. */
  const motivoNonCifrabile = computed(() => {
    if (cifrario.value) return null
    if (!autenticato.value) return t('identity.signInFirst')
    if (modo.value === 'readonly') return t('identity.readOnlyDrafts')
    if (modo.value === 'locale' && !sbloccato.value) return t('unlock.forDrafts')
    if (modo.value === 'nip07') return t('identity.noNip44')
    return t('identity.noCipher')
  })

  /** Signs a template with the active mode. */
  /**
   * Signs with the active identity. Right before the signature the template
   * gets NostrPad's `client` tag (`perLaFirma`): the user never sees it in a
   * form or a preview. `{ comeArriva: true }` signs exactly what it receives —
   * for the signing desk, which signs other people's events as they sent them.
   */
  async function firma(
    template: EventTemplate,
    opzioni: { comeArriva?: boolean } = {},
  ): Promise<NostrEvent> {
    // The template nearly always comes from a `ref`, and Vue wraps whatever
    // object you put inside one in a reactive Proxy. It has to be flattened
    // **before** being handed to the signer: see the comment on
    // `plainEventTemplate`.
    const piano = plainEventTemplate(opzioni.comeArriva ? template : perLaFirma(template))

    if (modo.value === 'nip07') {
      if (!import.meta.client || !window.nostr) {
        throw new Error(t('identity.extensionGone'))
      }
      return window.nostr.signEvent(piano)
    }

    if (modo.value === 'nip46') {
      // The phone or the bunker approves; the event comes back signed by the
      // user's key, which never reaches this page.
      return conFirmatario((r) => r.firma(piano))
    }

    if (modo.value === 'locale') {
      if (!chiaveInMemoria && !(await assicuraSblocco())) {
        throw new Error(t('identity.locked'))
      }
      if (!chiaveInMemoria) throw new Error(t('identity.locked'))
      return signWithSecretKey(piano, chiaveInMemoria)
    }

    throw new Error(motivoNonFirmabile.value ?? t('identity.cannotSign'))
  }

  return {
    modo,
    pubkey,
    inAttesaFirmatario,
    npub,
    chiaveCifrata,
    sbloccato,
    autenticato,
    puoFirmare,
    bloccata,
    motivoNonFirmabile,
    impostaRichiestaSblocco,
    assicuraSblocco,
    estensioneDisponibile,
    cifrario,
    motivoNonCifrabile,
    rilevaEstensione,
    ripristina,
    attendiRipristino,
    accediConEstensione,
    accediConFirmatarioRemoto,
    accediConChiave,
    accediSolaLettura,
    salvate,
    cambiaIdentita,
    dimentica,
    rinomina,
    ricordaNomeProfilo,
    sblocca,
    blocca,
    esci,
    firma,
  }
})
