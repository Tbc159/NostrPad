<script setup lang="ts">
import {
  completezzaEpisodio,
  getKindDefinition,
  normalizeHashtag,
  leggiBozzaEpisodio,
  mirrorBlob,
  parsePublicKeyInput,
  audioAdattoAlPodcast,
  type BozzaEpisodio,
  type DatiBozzaEpisodio,
  type TipoEpisodio,
} from '@nmc/nostr-core'
import { useConsegna } from '~/stores/consegna'

/**
 * The uploader, in two guises, three steps each: choose the files, upload
 * them to Blossom, then — optionally for media, necessarily for an episode —
 * publish an event that points to them.
 *
 * «generico» is Media → Upload: images, videos, notes, file cards.
 * «podcast» is Podcast → Episodes → New: the same flow with the mode fixed,
 * and around it what an episode alone needs: drafts, the proposal for
 * another key, and the offer to update the feed once published.
 */
const props = defineProps<{ modalita: 'generico' | 'podcast' }>()
const perPodcast = computed(() => props.modalita === 'podcast')

const { t } = useI18n()
const identita = useIdentity()
const upload = useUpload()
const bozza = useEventDraft()
const esistente = useEventoEsistente()
const schedaPodcast = useEventoEsistente()
const bozzeEpisodio = useBozzeEpisodio()
const consegna = useConsegna()
const rotta = useRoute()

/** True when an event is being recomposed starting from an already published one. */
const daPrecedente = ref(false)

/*
 * The flow has three moments, and the page keeps them separate because they
 * are different decisions: choosing a file is not uploading it, and uploading
 * it is not publishing it. There is no real coming back from Blossom — the
 * blob is identified by its hash and whoever knows it can download it again —
 * so the upload asks for a confirmation, instead of starting when the file is
 * chosen.
 */

// ─── The options, all optional ────────────────────────────────────────────
const titolo = ref('')
const descrizione = ref('')
/** For the episodes alone: the long notes, in Markdown, that go in the content. */
const noteEpisodio = ref('')
/** For the episodes alone: the image's URL, written or obtained by uploading it. */
const immagineEpisodio = ref('')
/*
 * For an episode that belongs to a series, or was out before. The GUID has no
 * field: it is kept from an episode or a draft read back (an import writes
 * it), never typed by hand.
 */
const guidOriginale = ref('')
/** The first publication's day (YYYY-MM-DD) and time (HH:MM), in the browser's zone. */
const primaGiorno = ref('')
const primaOra = ref('')
const primaPubblicazione = computed(() =>
  primaGiorno.value ? `${primaGiorno.value}T${primaOra.value || '00:00'}` : '',
)
const stagione = ref('')
const numeroEpisodio = ref('')
const tipoEpisodio = ref<'' | TipoEpisodio>('')
const hashtag = ref('')

/** The series fields, as the kind 54 definition and the draft take them. */
const datiSerie = computed(() => {
  const intero = (v: string): number | undefined => {
    const n = Number(v.trim())
    return v.trim() !== '' && Number.isInteger(n) && n > 0 ? n : undefined
  }
  const quando = primaPubblicazione.value ? Date.parse(primaPubblicazione.value) : Number.NaN
  return {
    ...(guidOriginale.value.trim() ? { guidOriginale: guidOriginale.value.trim() } : {}),
    ...(Number.isFinite(quando) ? { publishedAt: Math.floor(quando / 1000) } : {}),
    ...(intero(stagione.value) ? { stagione: intero(stagione.value) as number } : {}),
    ...(intero(numeroEpisodio.value) ? { numero: intero(numeroEpisodio.value) as number } : {}),
    ...(tipoEpisodio.value ? { tipoEpisodio: tipoEpisodio.value } : {}),
  }
})

/** Fills the series fields from an episode read back or a draft; `{}` clears them. */
function applicaSerie(d: {
  guidOriginale?: string
  publishedAt?: number
  stagione?: number
  numero?: number
  tipoEpisodio?: TipoEpisodio
}): void {
  guidOriginale.value = d.guidOriginale ?? ''
  const locale = d.publishedAt ? dataLocale(d.publishedAt) : ''
  primaGiorno.value = locale.slice(0, 10)
  primaOra.value = locale.slice(11, 16)
  stagione.value = d.stagione ? String(d.stagione) : ''
  numeroEpisodio.value = d.numero ? String(d.numero) : ''
  tipoEpisodio.value = d.tipoEpisodio ?? ''
}

/** Unix seconds as the value of a `datetime-local` input, in the browser's zone. */
function dataLocale(secondi: number): string {
  const d = new Date(secondi * 1000)
  const due = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}T${due(d.getHours())}:${due(d.getMinutes())}`
}

const tipiEpisodio = computed(() => [
  { value: '', label: t('uploader.episode.full') },
  { value: 'trailer', label: 'Trailer' },
  { value: 'bonus', label: 'Bonus' },
])
const avvisoContenuto = ref('')
const conAvviso = ref(false)

/**
 * The kind to publish with.
 *
 * It is not an aesthetic preference: it changes who will see the post. A
 * picture-first client filters for kind 20 and will never show a 1063, and
 * conversely a file client does not lay out galleries.
 */
type Formato = 'nota' | 'immagini' | 'video' | 'video-corto' | 'podcast' | 'file'
const formato = ref<Formato>(props.modalita === 'podcast' ? 'podcast' : 'nota')

/**
 * Which kind to publish with.
 *
 * It is not an aesthetic preference: **it changes who will see the post**. The
 * dedicated media kinds are more precise, but only whoever filters for them
 * shows them; a note with an attachment is rendered by any social client. That
 * is why the list starts there.
 */
const formati = computed<{ id: Formato; kind: number; etichetta: string; nota: string }[]>(() => {
  const quanti = upload.media.value.length
  const uno = quanti <= 1

  const tutti: { id: Formato; kind: number; etichetta: string; nota: string }[] = [
    {
      id: 'nota',
      kind: 1,
      etichetta: uno ? t('uploader.formats.note') : t('uploader.formats.notes', { n: quanti }),
      nota: t('uploader.formats.noteHint'),
    },
    {
      id: 'immagini',
      kind: 20,
      etichetta: uno ? t('uploader.formats.image') : t('uploader.formats.gallery', { n: quanti }),
      nota: t('uploader.formats.imageHint'),
    },
    { id: 'video', kind: 21, etichetta: 'Video', nota: t('uploader.formats.videoHint') },
    {
      id: 'video-corto',
      kind: 22,
      etichetta: t('uploader.formats.short'),
      nota: t('uploader.formats.shortHint'),
    },
    {
      id: 'podcast',
      kind: 54,
      etichetta: t('uploader.formats.episode'),
      nota: t('uploader.formats.episodeHint'),
    },
    {
      id: 'file',
      kind: 1063,
      etichetta: t('uploader.formats.file'),
      nota: t('uploader.formats.fileHint'),
    },
  ]
  // The episode has its own tab: here it is not one option among others.
  return perPodcast.value
    ? tutti.filter((f) => f.id === 'podcast')
    : tutti.filter((f) => f.id !== 'podcast')
})

const kindScelto = computed(() => formati.value.find((f) => f.id === formato.value)?.kind ?? 1)

/*
 * Signing through another identity (a NIP-46 delegation) is coming soon: the
 * event is signed by the active key. The asynchronous way stays — the
 * proposal file, which the podcast's key imports and signs.
 */

// The lower case applies to what is written here: the kinds write the `t`
// tags as they receive them, so as not to rewrite the ones read from other clients.
const listaHashtag = computed(() =>
  hashtag.value
    .split(/[,\s]+/)
    .map((s) => normalizeHashtag(s))
    .filter(Boolean),
)

/*
 * The format adapts to the type of file, while staying editable.
 *
 * For audio and for everything else the default value is the note with an
 * attachment, not the dedicated kind: it is the only one seen everywhere, and
 * a default that publishes something nobody shows would be a trap.
 */
/**
 * True when the format was decided by whoever sent us here — the Audio page, a
 * draft, a proposal — and the file's type must not reopen the question.
 */
const formatoForzato = ref(props.modalita === 'podcast')

watch(
  () => upload.media.value.length,
  () => {
    if (formatoForzato.value) return
    const primo = upload.media.value[0]
    if (!primo) return
    if (primo.mime.startsWith('image/')) formato.value = 'immagini'
    else if (primo.mime.startsWith('video/')) formato.value = 'video'
    else formato.value = 'nota'
  },
)

// ─── Choosing the files ───────────────────────────────────────────────────
const inputFile = ref<HTMLInputElement | null>(null)
const trascinamento = ref(false)

async function scegliFile(evento: Event): Promise<void> {
  const target = evento.target as HTMLInputElement
  if (!target.files?.length) return
  await upload.seleziona(target.files)
  // Clearing the field allows the same file to be chosen again, which
  // otherwise would generate no `change` event at all.
  target.value = ''
}

async function rilascia(evento: DragEvent): Promise<void> {
  trascinamento.value = false
  const files = evento.dataTransfer?.files
  if (files?.length) await upload.seleziona(files)
}

/** After an episode is published: the feed has to be rebuilt for the apps to see it. */
const propostaFeed = ref(true)
const episodioPubblicato = computed(
  () => perPodcast.value && bozza.pubblicato.value && bozza.template.value?.kind === 54,
)

function pesoLeggibile(byte: number): string {
  if (byte < 1024) return `${byte} B`
  if (byte < 1024 * 1024) return `${(byte / 1024).toFixed(1)} kB`
  return `${(byte / (1024 * 1024)).toFixed(1)} MB`
}

// ─── The event ───────────────────────────────────────────────────────────────
function nomeCaricato(url: string): { name?: string } {
  const nome = upload.caricati.value.find((m) => m.descrittore?.url === url)?.nome.trim()
  // A resumed draft without a name takes the address's last part: not a name.
  return nome && !url.endsWith(nome) ? { name: nome } : {}
}

/** The event these fields and files make, as the chosen kind's definition takes it. */
function inputEvento(): Record<string, unknown> | null {
  const allegati = upload.imeta.value
  const comune = {
    ...(listaHashtag.value.length ? { hashtags: listaHashtag.value } : {}),
    ...(conAvviso.value && avvisoContenuto.value.trim()
      ? { contentWarning: avvisoContenuto.value.trim() }
      : {}),
  }

  if (kindScelto.value === 1) {
    return {
      content: descrizione.value.trim(),
      attachments: allegati,
      ...(listaHashtag.value.length ? { hashtags: listaHashtag.value } : {}),
    }
  }

  if (kindScelto.value === 54) {
    // The audio alone ends up in the `audio` tag: an image uploaded alongside
    // is the cover, and goes in the `image` tag, not among the sources.
    const audio = allegati.filter((a) => (a.mime ?? '').startsWith('audio/'))
    // The duration is measured by the browser when the file is chosen; NIP-F4
    // does not provide for it, but the apps show it (itunes:duration) and
    // without it the episode's row is left without minutes.
    const durata = audio.find((a) => a.duration !== undefined)?.duration
    return {
      title: titolo.value.trim(),
      content: noteEpisodio.value.trim(),
      description: descrizione.value.trim(),
      ...(immagineEpisodio.value.trim() ? { image: immagineEpisodio.value.trim() } : {}),
      // The size goes with the file, so the feed never has to ask for it.
      audio: audio.map((a) => ({
        url: a.url,
        ...(a.mime ? { mime: a.mime } : {}),
        ...(a.size ? { size: a.size } : {}),
        // On Blossom the address is a hash: the name says which file it was.
        ...nomeCaricato(a.url),
      })),
      ...(durata ? { duration: durata } : {}),
      ...datiSerie.value,
    }
  }

  if (kindScelto.value === 20) {
    return {
      content: descrizione.value.trim(),
      ...(titolo.value.trim() ? { title: titolo.value.trim() } : {}),
      images: allegati,
      ...comune,
    }
  }

  if (kindScelto.value === 21 || kindScelto.value === 22) {
    return {
      content: descrizione.value.trim(),
      title: titolo.value.trim(),
      variants: allegati,
      ...comune,
    }
  }

  // 1063: one card per file. The first is composed and how many are left is
  // said, instead of pretending a single event holds them all.
  const primo = allegati[0]
  return primo ? { content: descrizione.value.trim(), ...primo } : null
}

/** The event as it would go out now, for the preview under the form. */
const anteprima = computed(() => {
  if (!upload.caricati.value.length) return null
  const input = inputEvento()
  return input ? bozza.prova(getKindDefinition(kindScelto.value), input) : null
})

function componi(): boolean {
  const definizione = getKindDefinition(kindScelto.value)
  if (!definizione) {
    bozza.errore.value = `Kind ${kindScelto.value}?`
    return false
  }
  const input = inputEvento()
  return input ? bozza.costruisci(definizione, input) : false
}

function ricomincia(): void {
  upload.azzera()
  bozza.azzera()
  daPrecedente.value = false
  esistente.errore.value = null
  titolo.value = ''
  descrizione.value = ''
  noteEpisodio.value = ''
  immagineEpisodio.value = ''
  applicaSerie({})
  hashtag.value = ''
  avvisoContenuto.value = ''
  conAvviso.value = false
  formatoForzato.value = false
  idBozza.value = null
  bozzaSalvata.value = null
  propostaImportata.value = null
  perChiaveProposta.value = ''
  erroreEpisodio.value = null
  propostaFeed.value = true
}

// ─── Picking an already published event up again ───────────────────────────
/**
 * Recomposes a media event starting from an already published one.
 *
 * It is not an edit and the form says so: the media kinds are **regular**,
 * hence as immutable as a note. The files, though, are not re-uploaded — they
 * are on Blossom already, identified by their hash.
 */
async function riprendi(id: string): Promise<void> {
  const trovato = await esistente.perId(id)
  if (!trovato) return

  const definizione = getKindDefinition(trovato.kind)
  if (!definizione) {
    esistente.errore.value = t('uploader.errors.unknownKind', { kind: trovato.kind })
    return
  }

  try {
    const dati = definizione.parse(trovato)
    daPrecedente.value = true

    descrizione.value = trovato.kind === 54 ? (dati.description ?? '') : (dati.content ?? '')
    noteEpisodio.value = trovato.kind === 54 ? (dati.content ?? '') : ''
    immagineEpisodio.value = trovato.kind === 54 ? (dati.image ?? '') : ''
    if (trovato.kind === 54) applicaSerie(dati)
    titolo.value = dati.title ?? ''
    hashtag.value = (dati.hashtags ?? []).join(' ')
    if (dati.contentWarning) {
      conAvviso.value = true
      avvisoContenuto.value = dati.contentWarning
    }

    formato.value =
      trovato.kind === 20
        ? 'immagini'
        : trovato.kind === 21
          ? 'video'
          : trovato.kind === 22
            ? 'video-corto'
            : trovato.kind === 54
              ? 'podcast'
              : 'file'
    formatoForzato.value = true

    // An episode declares its audio with `audio`, not with `imeta`: no hash
    // and no size. What is there is adopted, and that is said.
    const allegati =
      trovato.kind === 54
        ? (dati.audio ?? []).map((a: { url: string; mime?: string; name?: string }) => ({
            url: a.url,
            ...(a.mime ? { mime: a.mime } : {}),
            ...(a.name ? { nome: a.name } : {}),
          }))
        : trovato.kind === 1063
          ? [
              {
                url: dati.url,
                mime: dati.mime,
                sha256: dati.sha256,
                size: dati.size,
                dim: dati.dim,
                alt: dati.alt,
              },
            ]
          : (dati.images ?? dati.variants ?? [])

    upload.adotta(
      allegati.map((a: Record<string, unknown>) => ({
        nome:
          String(a.nome ?? '') ||
          String(a.url ?? '')
            .split('/')
            .pop() ||
          'file',
        imeta: a,
        copie: [String(a.url ?? '')],
        descrittore: {
          url: String(a.url ?? ''),
          sha256: String(a.sha256 ?? ''),
          size: Number(a.size ?? 0),
          type: String(a.mime ?? ''),
          uploaded: trovato.created_at,
        },
      })),
    )
  } catch (e) {
    esistente.errore.value = t('uploader.errors.unreadable', {
      why: e instanceof Error ? e.message : String(e),
    })
  }
}

// ─── Episodes: drafts, proposals, the image ────────────────────────────────
/*
 * An episode draft is the form's data plus the files already on Blossom. A
 * file chosen but not yet uploaded does not fit: it has no address. That is
 * said when saving, instead of suggesting it is there.
 */
const idBozza = ref<string | null>(null)
const bozzaSalvata = ref<BozzaEpisodio | null>(null)
const propostaImportata = ref<BozzaEpisodio | null>(null)
/** The optional npub of whoever should publish the exported proposal. */
const perChiaveProposta = ref('')
const erroreEpisodio = ref<string | null>(null)
const copiaInCorso = ref(false)
/** `null` until we have looked; then whether this key has a 10154 card. */
const haSchedaPodcast = ref<boolean | null>(null)

const allegatiPerBozza = computed(() =>
  upload.caricati.value.flatMap((m) =>
    m.descrittore
      ? [
          {
            nome: m.nome,
            imeta: upload.imeta.value.find((i) => i.url === m.descrittore?.url) ?? {
              url: m.descrittore.url,
            },
            descrittore: m.descrittore,
            copie: m.copie,
          },
        ]
      : [],
  ),
)

const datiEpisodio = computed(() => ({
  titolo: titolo.value.trim(),
  descrizione: descrizione.value.trim(),
  contenuto: noteEpisodio.value.trim(),
  hashtag: listaHashtag.value,
  ...(immagineEpisodio.value.trim() ? { immagine: immagineEpisodio.value.trim() } : {}),
  ...datiSerie.value,
}))

/** What is missing for the episode to be publishable. For the podcast alone. */
const completezza = computed(() =>
  completezzaEpisodio({ episodio: datiEpisodio.value, allegati: allegatiPerBozza.value }),
)

/** What is missing, in the interface's language (the core names it in Italian). */
const mancanti = computed(() =>
  completezza.value.manca.map((m) =>
    m === 'il titolo'
      ? t('uploader.missing.title')
      : m === 'la descrizione'
        ? t('uploader.missing.description')
        : m === 'un file audio su Blossom'
          ? t('uploader.missing.audio')
          : m,
  ),
)

/** How many chosen files are not on Blossom yet, and hence do not go into a draft. */
const nonAncoraCaricati = computed(() => upload.daCaricare.value.length)

function datiBozza(): DatiBozzaEpisodio {
  return {
    ...(idBozza.value ? { id: idBozza.value } : {}),
    ...(bozzaSalvata.value ? { creataAlle: bozzaSalvata.value.creataAlle } : {}),
    ...(identita.npub ? { preparataDa: identita.npub } : {}),
    ...(perChiaveProposta.value.trim() ? { perChiave: perChiaveProposta.value.trim() } : {}),
    episodio: datiEpisodio.value,
    allegati: allegatiPerBozza.value,
  }
}

function salvaBozza(): void {
  erroreEpisodio.value = null
  try {
    const salvata = bozzeEpisodio.salva(datiBozza())
    idBozza.value = salvata.id
    bozzaSalvata.value = salvata
  } catch (e) {
    erroreEpisodio.value = e instanceof Error ? e.message : String(e)
  }
}

/** Fills the form from a draft: the files come back as «already on Blossom». */
function applicaBozza(b: BozzaEpisodio): void {
  formato.value = 'podcast'
  formatoForzato.value = true
  titolo.value = b.episodio.titolo
  descrizione.value = b.episodio.descrizione
  noteEpisodio.value = b.episodio.contenuto
  immagineEpisodio.value = b.episodio.immagine ?? ''
  applicaSerie(b.episodio)
  hashtag.value = b.episodio.hashtag.join(' ')
  upload.adotta(b.allegati)
}

function caricaBozza(id: string): void {
  const trovata = bozzeEpisodio.trova(id)
  if (!trovata) {
    erroreEpisodio.value = t('uploader.errors.draftNotFound')
    return
  }
  idBozza.value = trovata.id
  bozzaSalvata.value = trovata
  applicaBozza(trovata)
}

/**
 * Downloads the draft as a proposal: whoever imports it sees this data, the
 * files already on Blossom, and signs with their own key.
 */
function esportaProposta(): void {
  erroreEpisodio.value = null
  let contenuto: string
  try {
    if (perChiaveProposta.value.trim()) parsePublicKeyInput(perChiaveProposta.value.trim())
    const proposta = bozzeEpisodio.salva(datiBozza())
    idBozza.value = proposta.id
    bozzaSalvata.value = proposta
    contenuto = JSON.stringify(proposta, null, 2)
  } catch (e) {
    erroreEpisodio.value = e instanceof Error ? e.message : String(e)
    return
  }
  const url = URL.createObjectURL(new Blob([contenuto], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `episode-proposal-${(titolo.value.trim() || 'untitled').replace(/[^\w-]+/g, '-').toLowerCase()}.json`
  a.click()
  URL.revokeObjectURL(url)
}

async function importaProposta(evento: Event): Promise<void> {
  const target = evento.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (!file) return
  erroreEpisodio.value = null
  try {
    const letta = leggiBozzaEpisodio(await file.text())
    propostaImportata.value = letta
    // An imported proposal is a new draft of *this* identity: it does not
    // inherit the id, so saving it overwrites nothing of the writer's.
    idBozza.value = null
    bozzaSalvata.value = null
    applicaBozza(letta)
  } catch (e) {
    erroreEpisodio.value = e instanceof Error ? e.message : String(e)
  }
}

/** The hexadecimal pubkey of the key the proposal expects, when readable. */
const chiaveAttesa = computed(() => {
  const p = propostaImportata.value?.perChiave
  if (!p) return null
  try {
    return parsePublicKeyInput(p)
  } catch {
    return null
  }
})

const propostaPerAltri = computed(
  () =>
    chiaveAttesa.value !== null &&
    identita.pubkey !== null &&
    chiaveAttesa.value !== identita.pubkey,
)

/**
 * Copies the proposal's files to your own Blossom server.
 *
 * On Blossom a file can be deleted only by whoever uploaded it: whoever
 * publishes an episode with files uploaded by somebody else depends on them.
 * The copy puts the bytes under your own key too — the same hash, the same
 * final URL with another host — and stays optional.
 */
async function copiaSuMioServer(): Promise<void> {
  const server = upload.server.value[0]
  if (!server || !identita.puoFirmare) return
  copiaInCorso.value = true
  erroreEpisodio.value = null
  try {
    const aggiornati = await Promise.all(
      allegatiPerBozza.value.map(async (a) => {
        const copia = await mirrorBlob(server, a.descrittore.url, a.descrittore.sha256, {
          firma: (t) => identita.firma(t),
          pubkey: identita.pubkey ?? '',
        })
        return {
          ...a,
          copie: a.copie.includes(server) ? a.copie : [...a.copie, server],
          imeta: { ...a.imeta, fallback: [...(a.imeta.fallback ?? []), copia.url] },
        }
      }),
    )
    upload.adotta(aggiornati)
  } catch (e) {
    erroreEpisodio.value = t('uploader.errors.copyFailed', {
      why: e instanceof Error ? e.message : String(e),
    })
  } finally {
    copiaInCorso.value = false
  }
}

/**
 * The audio the platforms do not accept in the enclosures.
 *
 * The feed declares them with the right MIME, but Apple, Spotify, Amazon and
 * YouTube read mp3 and m4a: a wav or an ogg would end up in the feed and stay
 * mute in the apps. It is said here, where you can still go back to the Audio
 * tab.
 */
const audioNonAdatti = computed(() =>
  upload.media.value.filter((m) => m.mime.startsWith('audio/') && !audioAdattoAlPodcast(m.mime)),
)

// The 10154 card is looked up only when needed: on the first visit to «podcast».
watch(
  formato,
  async (f) => {
    if (f !== 'podcast' || haSchedaPodcast.value !== null || !identita.pubkey) return
    haSchedaPodcast.value = (await schedaPodcast.perCoordinata(10154)) !== null
  },
  { immediate: true },
)

/*
 * The query is watched, not read once only: «Resume» leads from
 * /media/podcast to /media/podcast?bozza=…, the same route, and the component
 * does not remount. An `onMounted` here would have loaded the draft only when
 * arriving from another page — and indeed that happened.
 */
watch(
  () => [rotta.query.da, rotta.query.bozza] as const,
  ([da, idDaRiprendere]) => {
    if (typeof da === 'string' && da) void riprendi(da)
    else if (typeof idDaRiprendere === 'string' && idDaRiprendere) caricaBozza(idDaRiprendere)
  },
  { immediate: true },
)

onMounted(async () => {
  if (rotta.query.da || rotta.query.bozza) return
  // A file handed over by the Audio page: as though the user had chosen it
  // from disk. Only the Podcast tab collects it: that is where the Audio page sends.
  if (!perPodcast.value) return
  const consegnato = consegna.ritira()
  if (consegnato) await upload.seleziona([consegnato.file])
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <div>
      <component :is="perPodcast ? 'h2' : 'h1'" class="text-2xl font-bold tracking-tight">
        {{ perPodcast ? t('episodes.new') : t('media.upload') }}
      </component>
      <p class="mt-1 text-[var(--testo-tenue)]">
        {{ perPodcast ? t('uploader.leadEpisode') : t('uploader.lead') }}
      </p>
    </div>

    <ClientOnly>
      <div
        v-if="esistente.caricamento.value"
        class="superficie h-16 animate-pulse rounded-xl border"
      />
      <BaseAlert v-if="esistente.errore.value" tono="pericolo">
        {{ esistente.errore.value }}
      </BaseAlert>

      <BaseAlert v-if="daPrecedente" tono="avviso">
        <strong>{{ t('uploader.recompose.title') }}</strong>
        {{ t('uploader.recompose.text') }}
      </BaseAlert>

      <BaseAlert v-if="propostaImportata" :tono="propostaPerAltri ? 'avviso' : 'info'">
        <strong>{{ t('uploader.proposal.imported') }}</strong>
        <span v-if="propostaImportata.preparataDa" class="block break-all text-sm">
          {{ t('uploader.proposal.by', { who: propostaImportata.preparataDa }) }}
        </span>
        <span v-if="propostaImportata.perChiave" class="block break-all text-sm">
          {{ t('uploader.proposal.for', { key: propostaImportata.perChiave }) }}
        </span>
        <span class="mt-1 block">{{ t('uploader.proposal.check') }}</span>
        <span v-if="propostaPerAltri" class="mt-1 block">
          {{ t('uploader.proposal.otherKey') }}
        </span>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <BaseButton
            size="sm"
            :loading="copiaInCorso"
            :disabled="!identita.puoFirmare || !upload.server.value.length"
            @click="copiaSuMioServer"
          >
            {{ t('uploader.proposal.copy') }}
          </BaseButton>
          <span class="text-sm">{{ t('uploader.proposal.copyHint') }}</span>
        </div>
      </BaseAlert>

      <BaseAlert v-if="identita.motivoNonFirmabile" tono="avviso">
        {{ identita.motivoNonFirmabile }} {{ t('uploader.needsSignature') }}
      </BaseAlert>

      <BaseAlert v-if="!upload.server.value.length" tono="pericolo">
        {{ t('uploader.noServer') }}
        <NuxtLink to="/settings" class="underline">{{ t('nav.settings') }}</NuxtLink>
      </BaseAlert>
    </ClientOnly>

    <!-- ─────────── 1. Choosing, all local ─────────── -->
    <BaseCard
      :title="perPodcast ? t('uploader.step1Episode') : t('uploader.step1')"
      :subtitle="t('uploader.step1Hint')"
    >
      <div class="flex flex-col gap-4">
        <div
          class="rounded-[var(--raggio)] border-2 border-dashed p-6 text-center transition-colors"
          :class="trascinamento ? 'border-[var(--accento)] bg-[var(--sfondo-alt)]' : ''"
          @dragover.prevent="trascinamento = true"
          @dragleave.prevent="trascinamento = false"
          @drop.prevent="rilascia"
        >
          <p class="text-[var(--testo-tenue)]">{{ t('uploader.drop') }}</p>
          <BaseButton class="mt-3" :disabled="upload.inCorso.value" @click="inputFile?.click()">
            {{ t('image.uploadFile') }}
          </BaseButton>
          <input
            ref="inputFile"
            type="file"
            multiple
            class="sr-only"
            :accept="perPodcast ? 'audio/*,image/*' : 'image/*,video/*,audio/*,application/pdf'"
            @change="scegliFile"
          />
        </div>

        <p v-if="perPodcast" class="text-sm text-[var(--testo-tenue)]">
          {{ t('uploader.proposal.receive') }}
          <label class="cursor-pointer text-[var(--link)] underline">
            {{ t('uploader.proposal.import') }}
            <input
              type="file"
              accept="application/json,.json"
              class="sr-only"
              @change="importaProposta"
            />
          </label>
        </p>

        <BaseAlert v-if="erroreEpisodio" tono="pericolo">{{ erroreEpisodio }}</BaseAlert>

        <BaseAlert v-if="perPodcast && audioNonAdatti.length" tono="avviso">
          {{
            t('uploader.notMp3', {
              files: audioNonAdatti.map((m) => m.nome).join(', '),
              types: [...new Set(audioNonAdatti.map((m) => m.mime))].join(', '),
            })
          }}
        </BaseAlert>

        <ClientOnly>
          <p v-if="upload.fase.value.fase === 'analisi'" class="text-sm text-[var(--testo-tenue)]">
            {{ t('uploader.measuring', { name: upload.fase.value.nome }) }}
          </p>

          <ul v-if="!upload.nessunoSelezionato.value" class="flex flex-col gap-3">
            <li
              v-for="m in upload.media.value"
              :key="m.id"
              class="superficie flex flex-col gap-3 rounded-[var(--raggio)] border p-3 sm:flex-row"
            >
              <img
                v-if="m.mime.startsWith('image/')"
                :src="m.anteprima"
                :alt="m.alt"
                class="h-24 w-24 shrink-0 rounded-xl border object-cover"
              />
              <video
                v-else-if="m.mime.startsWith('video/')"
                :src="m.anteprima"
                class="h-24 w-24 shrink-0 rounded-xl border object-cover"
                controls
                muted
              />
              <div
                v-else
                class="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-[var(--sfondo-alt)] text-[var(--accento-forte)]"
              >
                <AppIcon :name="m.mime.startsWith('audio/') ? 'wave' : 'doc'" />
              </div>

              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="truncate font-medium">{{ m.nome }}</p>
                  <BaseBadge v-if="m.stato === 'in-attesa'">
                    {{ t('uploader.state.waiting') }}
                  </BaseBadge>
                  <BaseBadge v-else-if="m.stato === 'in-corso'" tono="avviso">
                    {{ t('uploader.state.running') }}
                  </BaseBadge>
                  <BaseBadge v-else-if="m.stato === 'caricato'" tono="successo">Blossom</BaseBadge>
                  <BaseBadge v-else tono="avviso">{{ t('uploader.state.failed') }}</BaseBadge>
                </div>
                <p class="text-sm text-[var(--testo-tenue)]">
                  {{ m.mime }} · {{ pesoLeggibile(m.dimensioneByte) }}
                  <template v-if="m.dim">· {{ m.dim }}</template>
                  <template v-if="m.descrittore">
                    ·
                    <code>{{ m.descrittore.sha256.slice(0, 12) }}…</code>
                  </template>
                  <template v-if="m.copie.length">
                    · {{ t('uploader.copies', { n: m.copie.length }) }}
                  </template>
                </p>
                <p v-if="m.errore" class="text-sm text-[var(--pericolo)]">{{ m.errore }}</p>
                <input
                  v-if="!m.mime.startsWith('audio/')"
                  :aria-label="t('uploader.altFor', { name: m.nome })"
                  class="superficie min-h-11 w-full rounded-xl border px-3"
                  :placeholder="t('uploader.altPlaceholder')"
                  :value="m.alt"
                  @input="upload.descrivi(m.id, ($event.target as HTMLInputElement).value)"
                />
              </div>

              <BaseButton
                size="sm"
                variant="fantasma"
                :disabled="upload.inCorso.value"
                @click="upload.rimuovi(m.id)"
              >
                {{ t('feedDetails.remove') }}
              </BaseButton>
            </li>
          </ul>
        </ClientOnly>
      </div>
    </BaseCard>

    <!-- ─────────── 2. Uploading to Blossom ─────────── -->
    <ClientOnly>
      <BaseCard
        v-if="!upload.nessunoSelezionato.value"
        :title="t('uploader.step2')"
        :subtitle="t('uploader.step2Hint')"
      >
        <div class="flex flex-col gap-3">
          <p v-if="upload.inCorso.value" class="flex items-center gap-2 text-sm">
            <span class="h-2 w-2 animate-pulse rounded-full bg-[var(--accento)]" />
            <span v-if="upload.fase.value.fase === 'invio'">
              {{
                t('uploader.sending', {
                  name: upload.fase.value.nome,
                  server: upload.fase.value.server,
                })
              }}
            </span>
            <span v-else-if="upload.fase.value.fase === 'replica'">
              {{ t('uploader.mirroring', { server: upload.fase.value.server }) }}
            </span>
          </p>

          <BaseAlert v-if="upload.errore.value" tono="pericolo">
            {{ upload.errore.value }}
          </BaseAlert>

          <BaseAlert v-if="upload.tuttoCaricato.value" tono="successo">
            {{ t('uploader.uploaded', { n: upload.caricati.value.length }) }}
            <template v-if="!perPodcast">{{ t('uploader.canStop') }}</template>
          </BaseAlert>

          <div class="flex flex-wrap gap-2">
            <BaseButton
              v-if="upload.daCaricare.value.length"
              variant="primario"
              :loading="upload.inCorso.value"
              :disabled="!identita.puoFirmare || !upload.server.value.length"
              @click="upload.caricaSelezionati()"
            >
              {{
                t('uploader.upload', {
                  n: upload.daCaricare.value.length,
                  server: upload.server.value[0] ?? '',
                })
              }}
            </BaseButton>
            <BaseButton v-if="!perPodcast && upload.tuttoCaricato.value" to="/media">
              {{ t('uploader.doneNoPost') }}
            </BaseButton>
            <BaseButton variant="fantasma" :disabled="upload.inCorso.value" @click="ricomincia">
              {{ t('compose.startOver') }}
            </BaseButton>
          </div>

          <ul v-if="upload.caricati.value.length" class="flex flex-col gap-1 text-sm">
            <li v-for="m in upload.caricati.value" :key="`url-${m.id}`" class="truncate">
              <a
                :href="m.descrittore?.url"
                target="_blank"
                rel="noopener noreferrer"
                class="text-[var(--link)] underline"
              >
                {{ m.descrittore?.url }}
              </a>
            </li>
          </ul>
        </div>
      </BaseCard>
    </ClientOnly>

    <!-- ─────────── 3. The event: an episode, or an optional post ─────────── -->
    <ClientOnly>
      <div
        v-if="upload.caricati.value.length || (perPodcast && !upload.nessunoSelezionato.value)"
        :class="perPodcast ? 'split' : ''"
      >
        <BaseCard
          :title="perPodcast ? t('uploader.step3Episode') : t('uploader.step3')"
          :subtitle="perPodcast ? t('uploader.step3EpisodeHint') : t('uploader.step3Hint')"
        >
          <form class="flex flex-col gap-4" @submit.prevent>
            <fieldset v-if="!perPodcast" class="flex flex-col gap-2">
              <legend class="mb-1 font-medium">{{ t('uploader.publishAs') }}</legend>
              <div class="flex flex-wrap gap-2" role="group">
                <button
                  v-for="f in formati"
                  :key="f.id"
                  type="button"
                  class="chip"
                  :class="{ on: formato === f.id }"
                  :aria-pressed="formato === f.id"
                  @click="formato = f.id"
                >
                  {{ f.etichetta }}
                  <span class="ml-1 text-xs opacity-70">{{ f.kind }}</span>
                </button>
              </div>
              <p class="text-sm text-[var(--testo-tenue)]">
                {{ formati.find((f) => f.id === formato)?.nota }}
              </p>
            </fieldset>

            <BaseAlert v-if="formato === 'nota'" tono="info">
              {{ t('uploader.noteInfo') }}
            </BaseAlert>
            <BaseAlert v-else-if="formato === 'file'" tono="avviso">
              {{ t('uploader.fileInfo') }}
            </BaseAlert>
            <BaseAlert v-else-if="formato === 'podcast' && haSchedaPodcast === false" tono="avviso">
              {{ t('uploader.episode.noCard') }}
              <NuxtLink to="/podcast/show" class="underline">{{ t('podcast.tabs.show') }}</NuxtLink>
            </BaseAlert>

            <BaseField
              v-if="formato !== 'nota'"
              v-slot="{ id, describedBy }"
              :label="t('uploader.title')"
              :required="['video', 'video-corto', 'podcast'].includes(formato)"
              :info="
                formato === 'podcast'
                  ? t('uploader.episode.titleInfo')
                  : formato === 'video' || formato === 'video-corto'
                    ? t('uploader.videoTitleInfo')
                    : undefined
              "
            >
              <BaseInput :id="id" v-model="titolo" :described-by="describedBy" />
            </BaseField>

            <BaseField
              v-slot="{ id, describedBy }"
              :label="formato === 'nota' ? t('uploader.noteText') : t('uploader.description')"
              :required="formato === 'podcast'"
              :info="formato === 'podcast' ? t('uploader.episode.descriptionInfo') : undefined"
            >
              <BaseTextarea :id="id" v-model="descrizione" :rows="3" :described-by="describedBy" />
            </BaseField>

            <template v-if="formato === 'podcast'">
              <BaseField
                v-slot="{ id, describedBy }"
                :label="t('uploader.episode.notes')"
                :info="t('uploader.episode.notesInfo')"
              >
                <BaseTextarea
                  :id="id"
                  v-model="noteEpisodio"
                  :rows="4"
                  :described-by="describedBy"
                />
              </BaseField>

              <div class="grid gap-3 sm:grid-cols-3">
                <BaseField v-slot="{ id }" :label="t('uploader.episode.number')">
                  <BaseInput :id="id" v-model="numeroEpisodio" type="number" />
                </BaseField>
                <BaseField v-slot="{ id }" :label="t('uploader.episode.season')">
                  <BaseInput :id="id" v-model="stagione" type="number" />
                </BaseField>
                <BaseField v-slot="{ id }" :label="t('uploader.episode.type')">
                  <BaseSelect :id="id" v-model="tipoEpisodio" :options="tipiEpisodio" />
                </BaseField>
              </div>
              <div class="grid gap-3 sm:grid-cols-2">
                <BaseField
                  v-slot="{ id }"
                  :label="t('uploader.episode.firstPublished')"
                  :info="t('uploader.episode.firstPublishedInfo')"
                >
                  <BaseDatePicker :id="id" v-model="primaGiorno" />
                </BaseField>
                <BaseField v-if="primaGiorno" v-slot="{ id }" :label="t('uploader.episode.time')">
                  <BaseTimePicker :id="id" v-model="primaOra" />
                </BaseField>
              </div>
            </template>

            <BaseField
              v-slot="{ id, describedBy }"
              label="Hashtag"
              :info="t('uploader.hashtagInfo')"
            >
              <BaseInput :id="id" v-model="hashtag" :described-by="describedBy" />
            </BaseField>

            <div v-if="formato !== 'nota' && formato !== 'podcast'" class="flex flex-col gap-2">
              <label class="flex items-center gap-2">
                <input v-model="conAvviso" type="checkbox" />
                {{ t('uploader.sensitive') }}
              </label>
              <BaseInput
                v-if="conAvviso"
                v-model="avvisoContenuto"
                :placeholder="t('uploader.sensitiveReason')"
              />
            </div>

            <BaseAlert v-if="formato === 'file' && upload.caricati.value.length > 1" tono="info">
              {{ t('uploader.oneFilePerCard', { n: upload.caricati.value.length - 1 }) }}
            </BaseAlert>

            <BaseAlert
              v-if="formato === 'podcast' && !completezza.pronta && upload.caricati.value.length"
              tono="avviso"
            >
              {{ t('uploader.episode.missing', { list: mancanti.join(', ') }) }}
            </BaseAlert>

            <ClientOnly>
              <EventPreview
                :template="bozza.firmato.value ? bozza.template.value : anteprima"
                :firmato="bozza.firmato.value"
                chiuso
              />
            </ClientOnly>

            <PublishBar
              :bozza="bozza"
              :componi="componi"
              :disabled="
                !upload.caricati.value.length || (formato === 'podcast' && !completezza.pronta)
              "
              @restart="ricomincia"
            >
              <BaseButton
                v-if="formato === 'podcast' && !bozza.pubblicato.value"
                @click="salvaBozza"
              >
                {{ t('uploader.saveDraft') }}
              </BaseButton>
            </PublishBar>

            <p
              v-if="formato === 'podcast' && nonAncoraCaricati"
              class="text-sm text-[var(--testo-tenue)]"
            >
              {{ t('uploader.notInDraft', { n: nonAncoraCaricati }) }}
            </p>
            <BaseBadge v-if="bozzaSalvata && formato === 'podcast'" tono="successo">
              {{ t('uploader.draftSaved') }} ·
              <NuxtLink to="/podcast/episodes" class="underline">
                {{ t('episodes.drafts') }}
              </NuxtLink>
            </BaseBadge>

            <!--
            The proposal: the same data as the draft, written to a file.
            Whoever imports it sees the files already on Blossom and signs with
            their key — the way to have an episode published by the podcast's
            key without that key being in this browser.
          -->
            <details v-if="formato === 'podcast'" class="superficie rounded-xl border p-3">
              <summary class="cursor-pointer font-medium">
                {{ t('uploader.proposal.title') }}
              </summary>
              <div class="mt-3 flex flex-col gap-3">
                <p class="text-sm text-[var(--testo-tenue)]">
                  {{ t('uploader.proposal.explain') }}
                </p>
                <BaseField
                  v-slot="{ id, describedBy }"
                  :label="t('uploader.proposal.forKey')"
                  :info="t('uploader.proposal.forKeyInfo')"
                >
                  <BaseInput
                    :id="id"
                    v-model="perChiaveProposta"
                    placeholder="npub1…"
                    :described-by="describedBy"
                  />
                </BaseField>
                <BaseButton class="w-fit" @click="esportaProposta">
                  {{ t('uploader.proposal.export') }}
                </BaseButton>
              </div>
            </details>

            <PublishResult v-if="bozza.invio.esito.value" :esito="bozza.invio.esito.value" />
          </form>
        </BaseCard>

        <!-- The episode's own image, beside the form as in the mockup. -->
        <BaseCard v-if="perPodcast">
          <MediaCopertinaQuadrata
            v-model="immagineEpisodio"
            :label="t('uploader.episode.image')"
            :hint="t('uploader.episode.imageHint')"
          />
        </BaseCard>
      </div>

      <!-- After an episode: the feed has to be rebuilt for the apps to see it. -->
      <BaseCard v-if="episodioPubblicato && propostaFeed" :title="t('episodes.updateFeed.title')">
        <p>{{ t('episodes.updateFeed.text') }}</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <BaseButton variant="primario" to="/podcast/feed?prepare=1">
            {{ t('episodes.updateFeed.go') }}
          </BaseButton>
          <BaseButton @click="propostaFeed = false">
            {{ t('episodes.updateFeed.later') }}
          </BaseButton>
        </div>
      </BaseCard>
    </ClientOnly>
  </div>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
@media (max-width: 980px) {
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
