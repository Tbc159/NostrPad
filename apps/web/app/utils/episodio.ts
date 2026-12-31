import {
  dataNelFeed,
  podcastEpisodeDefinition,
  type ModificheEpisodio,
  type NostrEvent,
  type TipoEpisodio,
} from '@nmc/nostr-core'

/** The episode card's form: every field as its input holds it. */
export interface ModuloEpisodio {
  titolo: string
  descrizione: string
  note: string
  immagine: string
  numero: string
  stagione: string
  /** Empty for a full episode, which is what a missing tag means. */
  tipo: '' | TipoEpisodio
  /** YYYY-MM-DD and HH:MM, in the browser's zone. */
  giorno: string
  ora: string
  esplicito: boolean
  motivo: string
  nomeFile: string
}

const due = (n: number): string => String(n).padStart(2, '0')

/** The last part of an address, readable: what a file is called when it has no name of its own. */
export function nomeDallIndirizzo(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
  } catch {
    return ''
  }
}

/** The form filled with a published episode. */
export function moduloDaEpisodio(evento: NostrEvent): ModuloEpisodio {
  const p = podcastEpisodeDefinition.parse(evento)
  const d = new Date(dataNelFeed(evento) * 1000)
  return {
    titolo: p.title,
    descrizione: p.description ?? '',
    note: p.content,
    immagine: p.image ?? '',
    numero: p.numero ? String(p.numero) : '',
    stagione: p.stagione ? String(p.stagione) : '',
    tipo: p.tipoEpisodio && p.tipoEpisodio !== 'full' ? p.tipoEpisodio : '',
    giorno: `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`,
    ora: `${due(d.getHours())}:${due(d.getMinutes())}`,
    esplicito: p.contentWarning !== undefined,
    motivo: p.contentWarning ?? '',
    nomeFile: p.audio[0]?.name ?? '',
  }
}

// Vue turns a number input's value into a number, whatever its type here says.
const normale = (v: string | number | boolean): string | boolean =>
  typeof v === 'boolean' ? v : String(v).trim()

const intero = (v: string): number | null => {
  const n = Number(v)
  return normale(v) !== '' && Number.isInteger(n) && n > 0 ? n : null
}

/**
 * What the form changes in the episode: only the fields that differ from how
 * it was filled. The rest is not sent, so what the form shows rounded — the
 * date has no seconds here — or cannot show is never rewritten by a save.
 */
export function modificheDalModulo(evento: NostrEvent, m: ModuloEpisodio): ModificheEpisodio {
  const era = moduloDaEpisodio(evento)
  const diverso = (...campi: (keyof ModuloEpisodio)[]): boolean =>
    campi.some((c) => normale(m[c]) !== normale(era[c]))
  const audio = podcastEpisodeDefinition.parse(evento).audio
  const primo = audio[0]
  const nome = m.nomeFile.trim()

  return {
    ...(diverso('titolo') ? { title: m.titolo.trim() } : {}),
    ...(diverso('descrizione') ? { description: m.descrizione.trim() || null } : {}),
    ...(diverso('note') ? { content: m.note.trim() } : {}),
    ...(diverso('immagine') ? { image: m.immagine.trim() || null } : {}),
    ...(diverso('numero') ? { numero: intero(m.numero) } : {}),
    ...(diverso('stagione') ? { stagione: intero(m.stagione) } : {}),
    ...(diverso('tipo') ? { tipoEpisodio: m.tipo || null } : {}),
    ...(diverso('giorno', 'ora')
      ? {
          publishedAt: m.giorno
            ? Math.floor(new Date(`${m.giorno}T${m.ora || '00:00'}`).getTime() / 1000)
            : null,
        }
      : {}),
    ...(diverso('esplicito', 'motivo')
      ? { contentWarning: m.esplicito ? m.motivo.trim() : null }
      : {}),
    // Without a MIME type the tag has no place for a name (see `tagAudio`).
    ...(primo?.mime && diverso('nomeFile')
      ? {
          audio: [
            {
              url: primo.url,
              mime: primo.mime,
              ...(primo.size ? { size: primo.size } : {}),
              ...(nome ? { name: nome } : {}),
            },
            ...audio.slice(1),
          ] as NonNullable<ModificheEpisodio['audio']>,
        }
      : {}),
  }
}
