/** What «Check the service» found: up or not, and whether it accepts the key. */
export interface SaluteServizio {
  media: boolean
  /** `null`: the service is up but gave no answer about the key. */
  chiave: boolean | null
}

export interface EsitoServizio {
  tono: 'successo' | 'avviso' | 'pericolo'
  /** The key of the text, under `settings.services`. */
  testo: 'healthy' | 'healthyKeyUnknown' | 'keyMissing' | 'keyRefused' | 'unhealthy'
}

/**
 * The outcome of the check, in one line.
 *
 * The health check is public: a service that answers it may still refuse every
 * download, and without a key it will. So the two are said apart.
 */
export function esitoServizio(salute: SaluteServizio, haChiave: boolean): EsitoServizio {
  if (!salute.media) return { tono: 'pericolo', testo: 'unhealthy' }
  if (!haChiave) return { tono: 'avviso', testo: 'keyMissing' }
  if (salute.chiave === false) return { tono: 'pericolo', testo: 'keyRefused' }
  if (salute.chiave === null) return { tono: 'avviso', testo: 'healthyKeyUnknown' }
  return { tono: 'successo', testo: 'healthy' }
}
