import {
  loadEventById,
  loadReplaceable,
  sorgentiDellAutore,
  type NostrEvent,
} from '@nmc/nostr-core'

import { useSincronizzazione } from '~/stores/sincronizzazione'

/**
 * Fetches an already published event from the relays, to reopen it in a form.
 *
 * Two ways of addressing it, which are not interchangeable:
 *
 *  - by **coordinate** (kind + author + `d` tag) for the replaceable events.
 *    It is the only correct way: the id changes on every rewrite, the
 *    coordinate does not, and it is the coordinate that tells the relay which
 *    version to replace.
 *  - by **id** for the regular events, which have no coordinate and of which
 *    only a copy can be recomposed.
 *
 * It reads from the relays and not from a local cache: an edit made by another
 * client would not be here, and republishing from an old version would delete
 * it silently.
 */
export function useEventoEsistente() {
  const { t } = useI18n()
  const pool = useRelayPool()
  const identita = useIdentity()
  const config = useClientConfig()

  const evento = ref<NostrEvent | null>(null)
  const caricamento = ref(false)
  const errore = ref<string | null>(null)

  const liste = useSincronizzazione()

  /**
   * Where to look: this device's read and write relays, the indexers, and —
   * for the active key's own events — the relays of its published list. That
   * list is waited for: on a new device the relays in force are still the
   * defaults, and the profile is on the user's own.
   */
  async function sorgentiPer(pubkey: string | null): Promise<string[]> {
    if (!pubkey || pubkey !== identita.pubkey) return sorgentiDellAutore(config.value)
    await liste.attendi(pubkey)
    return sorgentiDellAutore(config.value, liste.relayDellaChiave)
  }

  /**
   * The latest version of a replaceable/addressable.
   *
   * As a rule the active identity's; `autore` looks for it on another key —
   * which is needed when preparing an event somebody else will sign by
   * delegation, and the version to edit is theirs, not your own.
   */
  async function perCoordinata(
    kind: number,
    identificatore?: string,
    autore?: string,
  ): Promise<NostrEvent | null> {
    // Called from a page's `onMounted`, it would otherwise run before the
    // layout has restored the identity, and find nobody to look for.
    await identita.attendiRipristino()
    const pubkey = autore ?? identita.pubkey
    if (!pool || !pubkey) return null
    caricamento.value = true
    errore.value = null
    try {
      const trovato = await loadReplaceable(
        pool,
        await sorgentiPer(pubkey),
        {
          kind,
          pubkey,
          ...(identificatore !== undefined ? { identifier: identificatore } : {}),
        },
        { timeoutMs: 8000 },
      )
      evento.value = trovato
      if (!trovato) {
        errore.value = t('existing.none')
      }
      return trovato
    } catch (e) {
      errore.value = e instanceof Error ? e.message : String(e)
      return null
    } finally {
      caricamento.value = false
    }
  }

  async function perId(id: string): Promise<NostrEvent | null> {
    await identita.attendiRipristino()
    if (!pool) return null
    caricamento.value = true
    errore.value = null
    try {
      const trovato = await loadEventById(pool, await sorgentiPer(identita.pubkey), id, {
        timeoutMs: 8000,
      })
      evento.value = trovato
      if (!trovato) errore.value = t('existing.notFound')
      return trovato
    } catch (e) {
      errore.value = e instanceof Error ? e.message : String(e)
      return null
    } finally {
      caricamento.value = false
    }
  }

  return { evento, caricamento, errore, perCoordinata, perId }
}
