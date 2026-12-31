import { describe, expect, it } from 'vitest'

import { avvisiIntegrita } from '../app/utils/integrita'

const t = (chiave: string, valori: Record<string, string>): string =>
  [chiave, ...Object.values(valori)].join('|')
const file = (byte: number) => ({ blob: new Blob([new Uint8Array(byte)]) })

describe('the notes on a file that may not be whole', () => {
  it('says nothing of a file with the expected size', () => {
    expect(avvisiIntegrita(file(2_000_000), 'a.mp3', 2_000_100, t)).toEqual([])
    expect(avvisiIntegrita(file(2_000_000), 'a.mp3', undefined, t)).toEqual([])
  })

  it('names both sizes when they are far apart', () => {
    expect(avvisiIntegrita(file(1024 ** 2), 'a.mp3', 3 * 1024 ** 2, t)).toEqual([
      'import.sizeDiffers|a.mp3|1.0 MB|3.0 MB',
    ])
  })

  it('says when the length was not declared', () => {
    expect(
      avvisiIntegrita({ ...file(10), lunghezzaNonVerificata: true }, 'a.vtt', undefined, t),
    ).toEqual(['import.lengthUnknown|a.vtt'])
  })
})
