import { fondiTag, type EventTemplate, type Tag } from '@nmc/nostr-core'

/**
 * The pieces of the article editor that decide something: which version to
 * reopen, how the hashtags travel through their field, what an encrypted
 * draft keeps. They live here, away from the page, so a test can hold them.
 */

// --- Hashtags ----------------------------------------------------------------

/**
 * The hashtags as the form's field shows them.
 *
 * The comma is the only separator the field reads back: joining them with a
 * space would turn «podcast, nostr» into a single hashtag «podcast nostr» on
 * the next publication.
 */
export function hashtagPerCampo(hashtags: readonly string[]): string {
  return hashtags.join(', ')
}

/**
 * The field read back. The comma alone: splitting on spaces too would break a
 * hashtag like «Food & drink», read from another client's event, into three.
 */
export function hashtagDalCampo(campo: string): string[] {
  return campo
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

// --- Encrypted drafts ----------------------------------------------------------

/**
 * The template an encrypted draft keeps.
 *
 * Two things the bare build would get wrong:
 *
 *  - the tags the form does not write — read from the published article or
 *    added by hand — have to travel inside the draft, or reopening it and
 *    publishing would delete them;
 *  - `published_at` belongs to an article that has been out. The build always
 *    writes it, with the moment of the build; kept in the draft of an article
 *    never published, it would pass the save time off as the first
 *    publication, and the draft would reopen as an edit.
 */
export function templatePerBozza(
  costruito: EventTemplate,
  aggiuntivi: readonly Tag[],
  giaPubblicato: boolean,
): EventTemplate {
  const tags = fondiTag(costruito.tags, aggiuntivi)
  return {
    ...costruito,
    tags: giaPubblicato ? tags : tags.filter((t) => t[0] !== 'published_at'),
  }
}

// --- Which version to reopen ----------------------------------------------------

/**
 * Where a version of an article comes from: the draft in this browser, the
 * encrypted draft on the private relay, the article the relays serve.
 */
export type FonteArticolo = 'locale' | 'cifrata' | 'pubblicata'

export interface VersioneArticolo {
  fonte: FonteArticolo
  /** When it was last saved or published, in unix seconds. */
  quando: number
}

/** On equal times the published version wins: it is what readers already see. */
const PRECEDENZA: Record<FonteArticolo, number> = { pubblicata: 0, locale: 1, cifrata: 2 }

/**
 * The versions found, newest first: the first is the one to open.
 *
 * Opening a draft just because it exists was the old rule, and it lost work:
 * a draft left in this browser would reopen in place of an edit made later
 * from another device, and publishing it would bring the article back to how
 * it was.
 */
export function ordinaVersioni(versioni: readonly VersioneArticolo[]): VersioneArticolo[] {
  return [...versioni].sort(
    (a, b) => b.quando - a.quando || PRECEDENZA[a.fonte] - PRECEDENZA[b.fonte],
  )
}

/** True when the version in hand is a draft older than the published article. */
export function bozzaSuperata(
  aperta: VersioneArticolo,
  versioni: readonly VersioneArticolo[],
): boolean {
  if (aperta.fonte === 'pubblicata') return false
  const pubblicata = versioni.find((v) => v.fonte === 'pubblicata')
  return pubblicata !== undefined && pubblicata.quando > aperta.quando
}

/** True when the version in hand is the published one and a draft is newer. */
export function bozzaPiuRecente(
  aperta: VersioneArticolo,
  versioni: readonly VersioneArticolo[],
): boolean {
  if (aperta.fonte !== 'pubblicata') return false
  return versioni.some((v) => v.fonte !== 'pubblicata' && v.quando > aperta.quando)
}
