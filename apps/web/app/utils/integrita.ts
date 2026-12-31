import { pesoLontano, type FileScaricato } from '@nmc/nostr-core'

const mega = (byte: number): string => `${(byte / 1024 ** 2).toFixed(1)} MB`

/**
 * What to tell about a downloaded file that may not be whole.
 *
 * Neither case stops the copy: the origin declared no length, so a cut cannot
 * be ruled out, or the size is far from the one the old feed declares.
 */
export function avvisiIntegrita(
  file: Pick<FileScaricato, 'blob' | 'lunghezzaNonVerificata'>,
  nome: string,
  pesoDichiarato: number | undefined,
  t: (chiave: string, valori: Record<string, string>) => string,
): string[] {
  const avvisi: string[] = []
  if (file.lunghezzaNonVerificata) avvisi.push(t('import.lengthUnknown', { name: nome }))
  if (pesoDichiarato !== undefined && pesoLontano(file.blob.size, pesoDichiarato)) {
    avvisi.push(
      t('import.sizeDiffers', {
        name: nome,
        got: mega(file.blob.size),
        declared: mega(pesoDichiarato),
      }),
    )
  }
  return avvisi
}
