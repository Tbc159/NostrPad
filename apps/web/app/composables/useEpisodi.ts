import {
  cancellaVersioniPrecedenti,
  guidNelFeed,
  ultimaVersionePerGuid,
  type EventTemplate,
  type NostrEvent,
} from '@nmc/nostr-core'

/**
 * The active key's episodes, and publishing a new version of one.
 *
 * The list and an episode's card share what was read: opening an episode does
 * not wait for the relays again, and a version just published is there on
 * going back, even when a relay is slow to show it.
 */
export function useEpisodi() {
  const { t } = useI18n()
  const identita = useIdentity()
  const invio = usePublish()
  const propri = useEventiPropri([54], { limite: 500 })
  const letti = useState<NostrEvent[]>('episodi-letti', () => [])

  /** Published from here: kept even when a relay does not show them yet. */
  const pubblicati = useState<string[]>('episodi-pubblicati', () => [])

  // A reading replaces the previous one, so an episode deleted from another
  // client goes away; an empty one is more likely relays that did not answer.
  watch(propri.eventi, (nuovi) => {
    if (!nuovi.length) return
    const visti = new Set(nuovi.map((e) => e.id))
    letti.value = [
      ...nuovi,
      ...letti.value.filter((e) => pubblicati.value.includes(e.id) && !visti.has(e.id)),
    ]
  })

  /** Every version read, of the active key alone. */
  const eventi = computed(() => letti.value.filter((e) => e.pubkey === identita.pubkey))
  /** The current version of each episode, newest first. */
  const episodi = computed(() => ultimaVersionePerGuid(eventi.value))
  const trova = (guid: string): NostrEvent | null =>
    episodi.value.find((e) => guidNelFeed(e) === guid) ?? null

  /**
   * Signs and publishes the new version of an episode, then asks for the old
   * ones to go: without that a Nostr client that reads the episodes would
   * show both. The feed is right either way, so a request that does not go
   * out is said (`avviso`) and not counted as a failure.
   */
  async function ripubblica(
    template: EventTemplate,
    fase?: (quale: 'firma' | 'invio') => void,
  ): Promise<{ firmato: NostrEvent; avviso: string | null }> {
    fase?.('firma')
    const firmato = await identita.firma(template)
    fase?.('invio')
    if (!(await invio.pubblica(firmato))) {
      throw new Error(invio.errore.value ?? t('episodes.noRelay'))
    }
    pubblicati.value = [...pubblicati.value, firmato.id]
    letti.value = [...letti.value, firmato]

    const cancellazione = cancellaVersioniPrecedenti(
      firmato,
      eventi.value,
      Math.floor(Date.now() / 1000),
    )
    let avviso: string | null = null
    if (cancellazione) {
      try {
        const richiesta = await identita.firma(cancellazione)
        if (!(await invio.pubblica(richiesta))) {
          throw new Error(invio.errore.value ?? t('episodes.noRelay'))
        }
      } catch (e) {
        avviso = t('episodes.deletionFailed', { why: e instanceof Error ? e.message : String(e) })
      }
    }
    return { firmato, avviso }
  }

  return {
    episodi,
    trova,
    caricamento: propri.caricamento,
    /** Null until the relays have been read once. */
    ultimaLettura: propri.ultimaLettura,
    ripubblica,
  }
}
