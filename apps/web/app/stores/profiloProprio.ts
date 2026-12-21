import { displayName, getKindDefinition, type NostrEvent, type Profile } from '@nmc/nostr-core'
import { defineStore } from 'pinia'

import type { VoceIdentita } from '~/utils/identita'

/**
 * The active identity's profile (kind 0), for the name in the menu.
 *
 * It is read once per key and kept in memory: the menu is on every page, and
 * querying the relays on every change of route for a name that does not change
 * would be noise. When the profile is not there or does not arrive, the
 * shortened npub remains — which is a readable identity all the same, not an
 * error.
 *
 * The name read is also kept with the saved identity, so the switcher can show
 * it once another identity is active (see `utils/identita.ts`).
 */
export const useProfiloProprio = defineStore('profilo-proprio', () => {
  const identita = useIdentity()
  const profilo = ref<Profile | null>(null)
  const perChiave = ref<string | null>(null)
  const inCorso = ref(false)

  const nome = computed(() => {
    if (!identita.pubkey) return null
    return displayName(profilo.value ?? undefined, identita.pubkey)
  })

  /** True when the name shown comes from the profile and not from the key. */
  const daProfilo = computed(() => nomeDelProfilo(profilo.value) !== null)

  /** The name to show for a saved identity, the active one included; null when only its npub is left. */
  function nomeDi(voce: VoceIdentita): string | null {
    return nomeDellIdentita(voce, {
      pubkey: identita.pubkey,
      nome: nomeDelProfilo(profilo.value),
    })
  }

  /** The active identity's name: the fresh one, or the one kept until it arrives. */
  const nomeAttivo = computed(() => {
    const pubkey = identita.pubkey
    if (!pubkey) return null
    return nomeDi(identita.salvate.find((s) => s.pubkey === pubkey) ?? { pubkey })
  })

  /** Takes a profile in hand as the active identity's, and keeps its name. */
  function usa(pubkey: string, evento: NostrEvent): void {
    const definizione = getKindDefinition(0)
    const letto = definizione ? (definizione.parse(evento) as Profile) : null
    identita.ricordaNomeProfilo(pubkey, nomeDelProfilo(letto))
    if (identita.pubkey !== pubkey) return
    profilo.value = letto
    perChiave.value = pubkey
  }

  async function carica(): Promise<void> {
    const pubkey = identita.pubkey
    if (!pubkey || inCorso.value || perChiave.value === pubkey) return
    inCorso.value = true
    let trovato: NostrEvent | null = null
    let riuscito = false
    try {
      trovato = await useEventoEsistente().perCoordinata(0, undefined, pubkey)
      riuscito = true
    } catch {
      // Unreachable relays: the npub, or the name kept, stays.
    } finally {
      inCorso.value = false
    }
    // The identity changed while reading: the profile that arrived is still
    // that key's (its name is kept), but the menu needs the new one's.
    if (trovato) usa(pubkey, trovato)
    if (identita.pubkey !== pubkey) {
      void carica()
      return
    }
    if (riuscito && !trovato) {
      // No profile on the relays: the name kept, if any, is left as it is —
      // relays forget, and a missing profile is not a profile without a name.
      profilo.value = null
      perChiave.value = pubkey
    } else if (!riuscito) {
      profilo.value = null
    }
  }

  // When the identity changes — logging in, logging out — the name follows the new key.
  watch(
    () => identita.pubkey,
    (pubkey) => {
      if (pubkey !== perChiave.value) {
        profilo.value = null
        perChiave.value = null
      }
      if (pubkey) void carica()
    },
    { immediate: true },
  )

  return { nome, daProfilo, nomeAttivo, nomeDi, profilo, carica, usa }
})
