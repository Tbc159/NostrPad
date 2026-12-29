/** The card's fields an import edits, as the import page holds them. */
export interface CampiAdottabili {
  titolo: string
  descrizione: string
  immagine: string
  lingua: string
  email: string
  autore: string
  categoria: { principale: string; sotto?: string } | null
}

/** What an existing podcast card (kind 10154) says about the same fields. */
export interface SchedaEsistente {
  title: string
  description?: string
  image?: string
  language?: string
  email?: string
  autore?: string
  categories: { principale: string; sotto?: string }[]
}

/**
 * The fields of an adopted card: the imported feed's, and the existing card's
 * where the feed leaves one empty.
 *
 * The feed wins where both have a value: the card was made to receive that
 * podcast, and the feed is what its listeners already see. An empty value in
 * the feed (no email, no language) does not erase what the user wrote on the
 * card. Returns only the fields to change.
 */
export function campiDaCompletare(
  campi: CampiAdottabili,
  scheda: SchedaEsistente,
): Partial<CampiAdottabili> {
  const vuoto = (v: string): boolean => v.trim() === ''
  const patch: Partial<CampiAdottabili> = {}
  const testo = (campo: Exclude<keyof CampiAdottabili, 'categoria'>, dallaScheda?: string) => {
    if (vuoto(campi[campo]) && dallaScheda && !vuoto(dallaScheda)) patch[campo] = dallaScheda
  }
  testo('titolo', scheda.title)
  testo('descrizione', scheda.description)
  testo('immagine', scheda.image)
  testo('lingua', scheda.language)
  testo('email', scheda.email)
  testo('autore', scheda.autore)
  if (!campi.categoria && scheda.categories[0]) patch.categoria = scheda.categories[0]
  return patch
}
