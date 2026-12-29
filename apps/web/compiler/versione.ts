import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * What is running, written into the app when it is built.
 *
 * The version comes from this package's `package.json`; the commit and
 * whether the working tree had uncommitted changes come from git, so the page
 * says exactly which state of the repository a published copy was built from.
 * A build outside a git checkout (an archive, a container without `.git`)
 * says so instead of guessing, with an empty commit. `NOSTRPAD_COMMIT` can
 * stand in for git when the build runs where git is not available.
 */
export interface VersioneApp {
  versione: string
  /** Empty when it is not known. */
  commit: string
  /** The working tree had changes to tracked files: not the commit as it is. */
  modificato: boolean
  /** When it was built, ISO 8601. */
  build: string
  /** The public repository, from `package.json`, without a trailing `.git`; empty when not declared. */
  repository: string
}

const qui = fileURLToPath(new URL('.', import.meta.url))

function git(...argomenti: string[]): string | null {
  try {
    return execFileSync('git', argomenti, {
      cwd: qui,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

export function versioneApp(): VersioneApp {
  const pacchetto = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ) as {
    version?: string
    repository?: string | { url?: string }
  }
  const repo =
    typeof pacchetto.repository === 'string' ? pacchetto.repository : pacchetto.repository?.url
  const daAmbiente = process.env.NOSTRPAD_COMMIT?.trim() || null
  const commit = daAmbiente ?? git('rev-parse', '--short=7', 'HEAD')
  const stato = daAmbiente ? '' : git('status', '--porcelain', '--untracked-files=no')
  return {
    versione: pacchetto.version ?? '0.0.0',
    commit: commit || '',
    modificato: !!stato,
    build: new Date().toISOString(),
    repository: repo ? repo.replace(/^git\+/, '').replace(/\.git$/, '') : '',
  }
}
