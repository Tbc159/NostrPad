/** What the build wrote into the app: see `compiler/versione.ts`. */
export interface InfoVersione {
  versione: string
  /** Empty or null when it is not known. */
  commit: string | null
  modificato: boolean
  build: string
  repository: string | null
}

/**
 * The running version as one line: «v0.1.0 · 0cc87f6», with the mark for a
 * build made from uncommitted changes, or without a commit when git was not
 * there. The same line identifies a published copy against the repository
 * and against a tag.
 */
export function etichettaVersione(
  info: InfoVersione,
  testi: { modificato: string; senzaCommit: string },
): string {
  const parti = [`v${info.versione}`, info.commit || testi.senzaCommit]
  if (info.commit && info.modificato) parti.push(testi.modificato)
  return parti.join(' · ')
}

/** The address of the commit the build was made from, on the repository's site. */
export function urlCommit(info: InfoVersione): string | null {
  return info.repository && info.commit ? `${info.repository}/commit/${info.commit}` : null
}
