/**
 * The names of the identities saved in this browser.
 *
 * Only the active identity's profile is read from the relays. Asking them for
 * every saved key at once would tell them those keys belong to the same
 * person. So the other identities show the name their profile had the last
 * time this browser used them, kept with the saved identity.
 */

/** What naming needs of a saved identity. */
export interface VoceIdentita {
  pubkey: string
  /** The name in its profile (kind 0), as last read in this browser. */
  nomeProfilo?: string
  /** A name given by the client, e.g. a dedicated key named after its show. */
  etichetta?: string
}

/** The name a profile shows: its display name, else its name; null when it has neither. */
export function nomeDelProfilo(
  profilo: { display_name?: string; name?: string } | null | undefined,
): string | null {
  return profilo?.display_name?.trim() || profilo?.name?.trim() || null
}

/**
 * The name to show for a saved identity; null when only its npub is left.
 *
 * The active identity's profile, once it has arrived with a name, wins: it is
 * the freshest. Otherwise the name last read, then the client's label.
 */
export function nomeDellIdentita(
  voce: VoceIdentita,
  attiva: { pubkey: string | null; nome: string | null },
): string | null {
  if (voce.pubkey === attiva.pubkey && attiva.nome) return attiva.nome
  return voce.nomeProfilo?.trim() || voce.etichetta?.trim() || null
}

/**
 * The saved identities with one identity's profile name recorded, or removed
 * when the profile no longer has one.
 *
 * The same array when nothing changes, so the caller can skip writing it.
 */
export function conNomeProfilo<T extends VoceIdentita>(
  salvate: T[],
  pubkey: string,
  nome: string | null,
): T[] {
  const pulito = nome?.trim() || undefined
  const voce = salvate.find((s) => s.pubkey === pubkey)
  if (!voce || voce.nomeProfilo === pulito) return salvate
  return salvate.map((s) => {
    if (s.pubkey !== pubkey) return s
    const { nomeProfilo: _vecchio, ...resto } = s
    return (pulito ? { ...resto, nomeProfilo: pulito } : resto) as T
  })
}
