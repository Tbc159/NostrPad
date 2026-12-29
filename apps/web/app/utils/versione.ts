/** What the build wrote into the app: see `compiler/versione.ts`. */
export interface InfoVersione {
  versione: string
  /** Empty or null when it is not known. */
  commit: string | null
  build: string
  repository: string | null
}

/**
 * The running version as one line: «v0.1.0 · 0cc87f6», or without a commit
 * when git was not there. The same line identifies a published copy against
 * the repository and against a tag.
 */
export function etichettaVersione(info: InfoVersione, testi: { senzaCommit: string }): string {
  return [`v${info.versione}`, info.commit || testi.senzaCommit].join(' · ')
}

/** The address of the commit the build was made from, on the repository's site. */
export function urlCommit(info: InfoVersione): string | null {
  return info.repository && info.commit ? `${info.repository}/commit/${info.commit}` : null
}
