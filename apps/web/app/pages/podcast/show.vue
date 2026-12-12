<script setup lang="ts">
import {
  CATEGORIE_APPLE,
  MAX_CATEGORIE,
  PIATTAFORME,
  fileSuBlossom,
  getKindDefinition,
  parsePublicKeyInput,
  podcastGuidPerUrl,
  toNpub,
  type CategoriaPodcast,
  type Persona,
  type TipoPodcast,
  type Valore,
} from '@nmc/nostr-core'
import type { SceltaChiave } from '~/composables/useChiaveDedicata'
import { useProfiloProprio } from '~/stores/profiloProprio'

/**
 * Podcast → Show: the key the podcast lives on, the card (kind 10154) the apps
 * read, and the podcasts this identity is an author of (kind 10064).
 *
 * The key is asked only for a podcast that does not exist yet. An identity
 * that already has a card can start another podcast only on a dedicated key:
 * one podcast per key, as NIP-F4 models it.
 */
const { t } = useI18n()
useHead({ title: () => `${t('nav.podcast')} · ${t('brand')}` })

const identita = useIdentity()
const profiloProprio = useProfiloProprio()
const unlock = useUnlock()

onMounted(async () => {
  if (identita.pubkey) {
    void caricaAutore()
    await caricaPodcast()
  }
  vaiAlCampo()
})

/*
 * «Fix» on the Distribution tab leads here with the field in the hash
 * (`#fix-email`): once the card is loaded, the field is brought into view and
 * focused.
 */
const rottaCampo = useRoute()
function vaiAlCampo(): void {
  const hash = rottaCampo.hash
  if (!hash.startsWith('#fix-')) return
  void nextTick(() => {
    const el = document.querySelector<HTMLElement>(hash)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true })
  })
}
watch(
  () => identita.pubkey,
  (pubkey) => {
    if (!pubkey) return
    void caricaPodcast()
    void caricaAutore()
  },
)

// ─── The podcasts I am an author of (NIP-F4, kind 10064) ──────────────────
/*
 * The other half of the circle. The podcast's card says who the authors are,
 * but «a podcast can claim anyone»: it is the author, from their key, who
 * confirms. Optional and closed by default: only whoever works for a podcast
 * that is not their own identity needs it — with a delegation, for instance.
 */
const bozzaAutore = useEventDraft()
const autoreEsistente = useEventoEsistente()
/** The 10064 writes `p` alone: whatever else was there stays. */
const nomiDelFormAutore = ['p', 'client']
const conservatiAutore = useTagConservati(nomiDelFormAutore)
const tagExtraAutore = conservatiAutore.tags
const podcastDiCuiSonoAutore = ref<string[]>([])
const nuovoPodcast = ref('')
const erroreAutore = ref<string | null>(null)
const rotta = useRoute()

async function caricaAutore(): Promise<void> {
  const trovato = await autoreEsistente.perCoordinata(10064)
  if (!trovato) return
  const definizione = getKindDefinition(10064)
  if (!definizione) return
  try {
    podcastDiCuiSonoAutore.value = definizione.parse(trovato).podcasts
    conservatiAutore.fotografa(definizione, trovato, { podcasts: podcastDiCuiSonoAutore.value })
  } catch {
    // A malformed list: we start again from empty instead of blocking the profile.
  }
}

function aggiungiPodcast(): void {
  erroreAutore.value = null
  try {
    const hex = parsePublicKeyInput(nuovoPodcast.value.trim())
    if (!podcastDiCuiSonoAutore.value.includes(hex)) {
      podcastDiCuiSonoAutore.value = [...podcastDiCuiSonoAutore.value, hex]
    }
    nuovoPodcast.value = ''
  } catch (e) {
    erroreAutore.value = e instanceof Error ? e.message : String(e)
  }
}

function togliPodcast(hex: string): void {
  podcastDiCuiSonoAutore.value = podcastDiCuiSonoAutore.value.filter((p) => p !== hex)
}

function componiAutore(): boolean {
  const definizione = getKindDefinition(10064)
  if (!definizione) {
    bozzaAutore.errore.value = 'Kind 10064?'
    return false
  }
  return bozzaAutore.costruisci(
    definizione,
    { podcasts: podcastDiCuiSonoAutore.value },
    { aggiuntivi: tagExtraAutore.value },
  )
}

// Arriving from a just-connected delegation (`?autore-di=<npub>`), the
// podcast's key is in the field already and the section is open: the pointer
// only makes sense if it does not force you to copy it out again.
onMounted(() => {
  const suggerito = rotta.query['autore-di']
  if (typeof suggerito === 'string' && suggerito) {
    nuovoPodcast.value = suggerito
  }
})

// ─── Podcast (NIP-F4) ──────────────────────────────────────────────────────
/*
 * It is here and not in the media section because NIP-F4 models every podcast
 * as a *key of its own*: the show's card belongs to the identity, not to a
 * single episode. Podcast players read this one and can ignore kind 0
 * entirely.
 */
const bozzaPodcast = useEventDraft()
const podcastEsistente = useEventoEsistente()
/** The podcast card's tags that this form does not write. */
const nomiDelFormPodcast = [
  'title',
  'description',
  'image',
  'website',
  'category',
  'language',
  'email',
  'content-warning',
  'p',
  'client',
]
const conservatiPodcast = useTagConservati(nomiDelFormPodcast)
const tagExtraPodcast = conservatiPodcast.tags
/*
 * The card is redistributed from here, not from «Events» alone: this is the
 * place it is edited, and it is after an edit that you notice it sits on a
 * single relay. The most recent version this page knows is sent — the one just
 * published, when there is one, otherwise the one read from the relays.
 */
const ridistribuzionePodcast = useRidistribuzione()
const schedaDaRidistribuire = computed(() =>
  bozzaPodcast.pubblicato.value && bozzaPodcast.firmato.value
    ? bozzaPodcast.firmato.value
    : podcastEsistente.evento.value,
)
async function ridistribuisciPodcast(): Promise<void> {
  const evento = schedaDaRidistribuire.value
  if (!evento) return
  await ridistribuzionePodcast.ridistribuisci([{ evento, etichetta: t('show.card.title') }])
}

const podcastTitolo = ref('')
const podcastDescrizione = ref('')
const podcastImmagine = ref('')
const configClient = useClientConfig()
/** The old host still serving the cover, after an import that could not copy it. */
const copertinaAltrove = computed(() => {
  const url = podcastImmagine.value.trim()
  if (!url || fileSuBlossom(url, configClient.value.blossomServers)) return null
  try {
    return new URL(url).host
  } catch {
    return null
  }
})
/**
 * The show's websites: the first is the feed's `<link>`, the others are the
 * show's links on the platforms (Apple, Spotify…). NIP-F4 allows several
 * `website`s, so no special tag is needed: they are recognised by their domain.
 */
const podcastSiti = ref<string[]>([])
const nuovoSito = ref('')
const haPodcast = ref(false)

/*
 * The feed: its stable address and identity, and what NIP-F4 does not cover.
 *
 * `podcast:guid` is written once and never recomputed: an imported show
 * inherits the old host's, a new one gets it from its stable address at the
 * first publication that has both. Recomputing it would make the show another
 * podcast for Podcast Index and for Fountain.
 */
const podcastFeedUrl = ref('')
const podcastFeedSalvato = ref<string | null>(null)
const podcastGuid = ref<string | null>(null)
const podcastAutoreFeed = ref('')
const podcastTipo = ref<TipoPodcast>('episodic')
const podcastValore = ref<Valore | undefined>(undefined)
const podcastFinanziamenti = ref<{ url: string; testo?: string }[]>([])
const podcastPersone = ref<Persona[]>([])

/*
 * Beyond NIP-F4: what the platforms demand in the feed.
 *
 * The category (Apple, Amazon), the language, the email for the ownership
 * verification (Spotify, Amazon, YouTube), the explicit flag. NIP-F4 does not
 * provide for them; they sit in the 10154 with simple tags the feed's service
 * can read.
 */
const podcastCategorie = ref<CategoriaPodcast[]>([])
const nuovaPrincipale = ref('')
const nuovaSotto = ref('')
const podcastLingua = ref('it')
const podcastEmail = ref('')
const podcastEsplicito = ref(false)

const principaliApple = Object.keys(CATEGORIE_APPLE).map((c) => ({ value: c, label: c }))
const sottoDisponibili = computed(() =>
  (CATEGORIE_APPLE[nuovaPrincipale.value] ?? []).map((c) => ({ value: c, label: c })),
)
watch(nuovaPrincipale, () => (nuovaSotto.value = ''))

function aggiungiCategoria(): void {
  if (!nuovaPrincipale.value || podcastCategorie.value.length >= MAX_CATEGORIE) return
  const c: CategoriaPodcast = {
    principale: nuovaPrincipale.value,
    ...(nuovaSotto.value ? { sotto: nuovaSotto.value } : {}),
  }
  const stessa = (x: CategoriaPodcast) => x.principale === c.principale && x.sotto === c.sotto
  if (!podcastCategorie.value.some(stessa)) podcastCategorie.value = [...podcastCategorie.value, c]
  nuovaPrincipale.value = ''
  nuovaSotto.value = ''
}

function togliCategoria(i: number): void {
  podcastCategorie.value = podcastCategorie.value.filter((_, k) => k !== i)
}

const etichettaCategoria = (c: CategoriaPodcast): string =>
  c.sotto ? `${c.principale} › ${c.sotto}` : c.principale

/** The name of the platform a website belongs to, from the domain; otherwise «website». */
function etichettaSito(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase()
    const p = PIATTAFORME.find((x) =>
      x.dominiShow.some((d) => host === d || host.endsWith(`.${d}`)),
    )
    return p ? p.nome : t('show.card.website')
  } catch {
    return t('show.card.website')
  }
}

function aggiungiSito(): void {
  const s = nuovoSito.value.trim()
  if (!s) return
  const url = conSchema(s)
  if (!podcastSiti.value.includes(url)) podcastSiti.value = [...podcastSiti.value, url]
  nuovoSito.value = ''
}

function togliSito(url: string): void {
  podcastSiti.value = podcastSiti.value.filter((x) => x !== url)
}

/**
 * The authors the card declares, with their role (`host`, `cohost`,
 * `editor`). It is the half of the cross-check on the podcast's side: the
 * other is the kind 10064 each author publishes on their own key.
 */
const podcastAutori = ref<{ pubkey: string; role: string }[]>([])
const nuovoAutore = ref('')
const nuovoRuolo = ref('host')
const erroreAutorePodcast = ref<string | null>(null)
const ruoli = [
  { value: 'host', label: 'host' },
  { value: 'cohost', label: 'cohost' },
  { value: 'editor', label: 'editor' },
]

function aggiungiAutorePodcast(): void {
  erroreAutorePodcast.value = null
  try {
    const hex = parsePublicKeyInput(nuovoAutore.value.trim())
    podcastAutori.value = [
      ...podcastAutori.value.filter((a) => a.pubkey !== hex),
      { pubkey: hex, role: nuovoRuolo.value },
    ]
    nuovoAutore.value = ''
  } catch (e) {
    erroreAutorePodcast.value = e instanceof Error ? e.message : String(e)
  }
}

function togliAutorePodcast(hex: string): void {
  podcastAutori.value = podcastAutori.value.filter((a) => a.pubkey !== hex)
}

/*
 * Who signs: this key for now. Signing through another identity (a desk
 * opened elsewhere, NIP-46) is shown as coming soon.
 */

/*
 * Which key the podcast lives on, asked before the first card on this key.
 *
 * Asked first because the answer can change the key: filling in the card and
 * then moving to a dedicated key would empty the form under the user's eyes.
 */
const sceltaChiavePodcast = ref<SceltaChiave | null>(null)
const dedicataProfilo = ref<{ pubkey: string; autore: string; titolo: string } | null>(null)
const serveSceltaChiave = computed(
  () =>
    !haPodcast.value &&
    sceltaChiavePodcast.value !== 'questa' &&
    dedicataProfilo.value?.pubkey !== identita.pubkey,
)

/**
 * Another podcast, from an identity that has one already: only on a new,
 * dedicated key. The personal choice is shown, and closed.
 */
const altroPodcast = ref(false)
const altroScelta = ref<SceltaChiave | null>('dedicata')
function altroCreato(dati: { pubkey: string; autore: string; titolo: string }): void {
  altroPodcast.value = false
  chiaveDedicataCreata(dati)
}

/** The encrypted key, as a file: the same backup the key had when it was created. */
function scaricaBackup(): void {
  const ncryptsec = identita.chiaveCifrata
  if (!ncryptsec || !identita.npub) return
  const testo = [
    t('podcastKey.backupFile.heading', { name: podcastTitolo.value || identita.npub }),
    '',
    `npub: ${identita.npub}`,
    `ncryptsec (NIP-49): ${ncryptsec}`,
    '',
    t('podcastKey.backupFile.howTo'),
    '',
  ].join('\n')
  const url = URL.createObjectURL(new Blob([testo], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'podcast-key.txt'
  a.click()
  URL.revokeObjectURL(url)
}

/** A new dedicated key starts its card with the show's name and the personal key as host. */
function applicaDedicata(): void {
  const d = dedicataProfilo.value
  if (!d || d.pubkey !== identita.pubkey || haPodcast.value) return
  if (!podcastTitolo.value) podcastTitolo.value = d.titolo
  if (!podcastAutori.value.some((a) => a.pubkey === d.autore)) {
    podcastAutori.value = [...podcastAutori.value, { pubkey: d.autore, role: 'host' }]
  }
}

function chiaveDedicataCreata(dati: { pubkey: string; autore: string; titolo: string }): void {
  dedicataProfilo.value = dati
  applicaDedicata()
}

function svuotaPodcast(): void {
  podcastTitolo.value = ''
  podcastDescrizione.value = ''
  podcastImmagine.value = ''
  podcastSiti.value = []
  podcastAutori.value = []
  podcastCategorie.value = []
  podcastLingua.value = 'it'
  podcastEmail.value = ''
  podcastEsplicito.value = false
  podcastFeedUrl.value = ''
  podcastFeedSalvato.value = null
  podcastGuid.value = null
  podcastAutoreFeed.value = ''
  podcastTipo.value = 'episodic'
  podcastValore.value = undefined
  podcastFinanziamenti.value = []
  podcastPersone.value = []
  conservatiPodcast.azzera()
  haPodcast.value = false
}

async function caricaPodcast(): Promise<void> {
  svuotaPodcast()
  const trovato = await podcastEsistente.perCoordinata(10154)
  if (!trovato) {
    applicaDedicata()
    return
  }
  const definizione = getKindDefinition(10154)
  if (!definizione) return
  try {
    const dati = definizione.parse(trovato)
    podcastTitolo.value = dati.title
    podcastDescrizione.value = dati.description ?? ''
    podcastImmagine.value = dati.image ?? ''
    podcastSiti.value = [...dati.websites]
    podcastAutori.value = dati.authors.map((a: { pubkey: string; role?: string }) => ({
      pubkey: a.pubkey,
      role: a.role ?? 'host',
    }))
    podcastCategorie.value = dati.categories.map((c: CategoriaPodcast) => ({
      principale: c.principale,
      ...(c.sotto ? { sotto: c.sotto } : {}),
    }))
    podcastLingua.value = dati.language ?? 'it'
    podcastEmail.value = dati.email ?? ''
    podcastEsplicito.value = dati.contentWarning !== undefined
    podcastFeedSalvato.value = dati.feedUrl ?? null
    podcastFeedUrl.value = dati.feedUrl ?? ''
    podcastGuid.value = dati.podcastGuid ?? null
    podcastAutoreFeed.value = dati.autore ?? ''
    podcastTipo.value = dati.tipo ?? 'episodic'
    podcastValore.value = dati.valore
    podcastFinanziamenti.value = dati.finanziamenti.map((f: { url: string; testo?: string }) => ({
      ...f,
    }))
    podcastPersone.value = dati.persone.map((p: Persona) => ({ ...p }))
    conservatiPodcast.fotografa(definizione, trovato, {
      title: dati.title,
      description: dati.description ?? '',
      image: dati.image ?? '',
      ...(podcastSiti.value.length ? { websites: podcastSiti.value } : {}),
      ...(podcastAutori.value.length ? { authors: podcastAutori.value } : {}),
      ...(podcastCategorie.value.length ? { categories: podcastCategorie.value } : {}),
      ...(dati.language ? { language: dati.language } : {}),
      ...(dati.email ? { email: dati.email } : {}),
      ...(dati.contentWarning !== undefined ? { contentWarning: dati.contentWarning } : {}),
      ...(dati.podcastGuid ? { podcastGuid: dati.podcastGuid } : {}),
      ...(dati.feedUrl ? { feedUrl: dati.feedUrl } : {}),
      ...(dati.autore ? { autore: dati.autore } : {}),
      ...(dati.tipo ? { tipo: dati.tipo } : {}),
      ...(dati.valore ? { valore: dati.valore } : {}),
      persone: dati.persone,
      finanziamenti: dati.finanziamenti,
    })
    haPodcast.value = true
  } catch {
    // A malformed card: the form is left empty instead of blocking the profile.
  }
}

/**
 * The show's `podcast:guid`, for a card that has none: written once, never
 * recomputed.
 *
 * A new card with a stable address takes it from that address. A card already
 * on the relays may have had its feed published already, with the identity
 * of the address it was served at: that one is written into the card by the
 * next feed publication (Feed tab), not guessed here.
 */
async function identitaDaScrivere(feedUrl: string): Promise<string | null> {
  if (haPodcast.value) return null
  return feedUrl ? podcastGuidPerUrl(feedUrl) : null
}

/** The card these fields make, as the kind's definition takes it. */
function inputPodcast(): Record<string, unknown> {
  const feedUrl = podcastFeedUrl.value.trim()
  return {
    title: podcastTitolo.value.trim(),
    description: podcastDescrizione.value.trim(),
    image: podcastImmagine.value.trim(),
    ...(podcastSiti.value.length ? { websites: podcastSiti.value } : {}),
    ...(podcastAutori.value.length ? { authors: podcastAutori.value } : {}),
    ...(podcastCategorie.value.length ? { categories: podcastCategorie.value } : {}),
    ...(podcastLingua.value.trim() ? { language: podcastLingua.value.trim() } : {}),
    ...(podcastEmail.value.trim() ? { email: podcastEmail.value.trim() } : {}),
    ...(podcastEsplicito.value ? { contentWarning: '' } : {}),
    ...(podcastGuid.value ? { podcastGuid: podcastGuid.value } : {}),
    ...(feedUrl ? { feedUrl } : {}),
    ...(podcastAutoreFeed.value.trim() ? { autore: podcastAutoreFeed.value.trim() } : {}),
    tipo: podcastTipo.value,
    ...(podcastValore.value ? { valore: podcastValore.value } : {}),
    persone: podcastPersone.value.filter((p) => p.nome.trim() !== ''),
    finanziamenti: podcastFinanziamenti.value.filter((f) => f.url.trim() !== ''),
  }
}

/** The card as it would go out now, for the preview under the form. */
const anteprimaPodcast = computed(() =>
  podcastCompleto.value
    ? bozzaPodcast.prova(getKindDefinition(10154), inputPodcast(), {
        aggiuntivi: tagExtraPodcast.value,
      })
    : null,
)

async function componiPodcast(): Promise<boolean> {
  const definizione = getKindDefinition(10154)
  if (!definizione) {
    bozzaPodcast.errore.value = 'Kind 10154?'
    return false
  }
  if (!podcastGuid.value) podcastGuid.value = await identitaDaScrivere(podcastFeedUrl.value.trim())
  // NIP-F4 wants the description and the image: the `build` refuses them
  // empty, and the form asks for them first instead of letting the error arrive.
  return bozzaPodcast.costruisci(definizione, inputPodcast(), {
    aggiuntivi: tagExtraPodcast.value,
  })
}

/**
 * A website written without a scheme — «tbc159.github.io/…» — ends up in the
 * RSS feed as the `<link>`, and the validators refuse it because it is not a
 * URL. Better to complete it here than to find out on Podcast Index.
 */
const conSchema = (sito: string): string => {
  const s = sito.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`
}

const podcastCompleto = computed(
  () =>
    podcastTitolo.value.trim() !== '' &&
    podcastDescrizione.value.trim() !== '' &&
    podcastImmagine.value.trim() !== '',
)
</script>

<template>
  <ClientOnly>
    <SenzaIdentita v-if="!identita.autenticato" :cosa="t('show.what')" />

    <div v-else class="split">
      <div class="flex flex-col gap-6">
        <!-- ── The key ── -->
        <BaseCard v-if="haPodcast && !altroPodcast" :title="t('podcastKey.title')">
          <div class="flex flex-col gap-3">
            <p class="text-sm text-[var(--testo-tenue)]">{{ t('show.key.existing') }}</p>
            <div class="flex flex-wrap items-center gap-2">
              <code class="superficie min-w-0 truncate rounded-xl border px-3 py-2 text-xs">
                {{ identita.npub }}
              </code>
              <BaseButton
                v-if="identita.modo === 'locale' && identita.chiaveCifrata"
                size="sm"
                @click="scaricaBackup"
              >
                {{ t('podcastKey.backup') }}
              </BaseButton>
              <BaseButton v-if="identita.bloccata" size="sm" @click="unlock.ask()">
                <AppIcon name="lock" :size="16" />
                {{ t('settings.identity.unlock') }}
              </BaseButton>
            </div>
            <button
              type="button"
              class="w-fit text-sm text-[var(--link)] underline"
              @click="altroPodcast = true"
            >
              {{ t('show.key.another') }}
            </button>
          </div>
        </BaseCard>

        <BaseCard v-if="altroPodcast">
          <MediaChiavePodcast
            v-model="altroScelta"
            :blocco-questa="t('show.key.oneEach')"
            @creata="altroCreato"
          />
          <BaseButton variant="fantasma" class="mt-3 w-fit" @click="altroPodcast = false">
            {{ t('picker.cancel') }}
          </BaseButton>
        </BaseCard>

        <BaseCard v-else-if="serveSceltaChiave">
          <MediaChiavePodcast v-model="sceltaChiavePodcast" @creata="chiaveDedicataCreata" />
        </BaseCard>

        <BaseAlert v-if="dedicataProfilo?.pubkey === identita.pubkey && !haPodcast" tono="successo">
          {{ t('show.key.onNewKey', { name: dedicataProfilo.titolo }) }}
        </BaseAlert>

        <!-- ── Who signs: this key; delegation is coming soon ── -->
        <BaseCard v-if="!serveSceltaChiave && !altroPodcast">
          <BaseField v-slot="{ id }" :label="t('show.signer.label')" :info="t('show.signer.info')">
            <select :id="id" class="superficie min-h-11 w-full rounded-xl border px-3">
              <option>{{ t('show.signer.thisKey') }}</option>
              <option disabled>{{ t('show.signer.delegation') }}</option>
            </select>
          </BaseField>
        </BaseCard>
        <div v-if="!serveSceltaChiave && !altroPodcast" class="flex flex-col gap-3">
          <BaseAlert tono="avviso">
            <strong>{{ t('common.comingSoon') }}</strong>
            · {{ t('show.ask.soon') }}
          </BaseAlert>
          <fieldset disabled class="soonset">
            <BaseCard :title="t('show.ask.title')" :subtitle="t('show.ask.subtitle')">
              <div class="grid gap-3 sm:grid-cols-2">
                <BaseField v-slot="{ id }" :label="t('show.ask.author')">
                  <BaseInput :id="id" model-value="" placeholder="npub1…" />
                </BaseField>
                <BaseField v-slot="{ id }" :label="t('show.ask.desk')">
                  <BaseInput :id="id" model-value="" placeholder="bunker://…" />
                </BaseField>
              </div>
              <BaseButton variant="primario" class="mt-3">{{ t('show.ask.connect') }}</BaseButton>
            </BaseCard>
          </fieldset>
        </div>

        <!-- ── The card ── -->
        <BaseCard
          v-if="!serveSceltaChiave && !altroPodcast"
          :title="t('show.card.title')"
          :subtitle="t('show.card.subtitle')"
        >
          <form class="flex flex-col gap-4" @submit.prevent>
            <BaseField v-slot="{ id, describedBy }" :label="t('show.card.name')" required>
              <BaseInput :id="id" v-model="podcastTitolo" :described-by="describedBy" />
            </BaseField>

            <BaseField
              id="fix-descrizione"
              v-slot="{ id, describedBy }"
              :label="t('show.card.description')"
              required
              :info="t('show.card.descriptionInfo')"
            >
              <BaseTextarea
                :id="id"
                v-model="podcastDescrizione"
                :rows="3"
                :described-by="describedBy"
              />
            </BaseField>

            <div class="grid gap-3 sm:grid-cols-2">
              <BaseField
                id="fix-lingua"
                v-slot="{ id, describedBy }"
                :label="t('show.card.language')"
                :info="t('show.card.languageInfo')"
              >
                <BaseInput
                  :id="id"
                  v-model="podcastLingua"
                  placeholder="en"
                  :described-by="describedBy"
                />
              </BaseField>
              <BaseField
                id="fix-email"
                v-slot="{ id, describedBy }"
                :label="t('show.card.email')"
                :info="t('show.card.emailInfo')"
              >
                <BaseInput
                  :id="id"
                  v-model="podcastEmail"
                  type="email"
                  placeholder="name@example.com"
                  :described-by="describedBy"
                />
              </BaseField>
            </div>

            <!-- ── Categories ── -->
            <div id="fix-categoria" class="flex flex-col gap-2">
              <p class="font-medium">
                {{ t('show.card.category') }}
                <span class="font-normal text-[var(--testo-tenue)]">
                  — {{ t('show.card.categoryHint', { n: MAX_CATEGORIE }) }}
                </span>
              </p>
              <ul v-if="podcastCategorie.length" class="flex flex-wrap gap-2 text-sm">
                <li
                  v-for="(c, i) in podcastCategorie"
                  :key="etichettaCategoria(c)"
                  class="superficie flex items-center gap-2 rounded-full border px-3 py-1"
                >
                  <span>{{ etichettaCategoria(c) }}</span>
                  <BaseBadge v-if="i === 0">{{ t('show.card.primary') }}</BaseBadge>
                  <button
                    type="button"
                    class="text-xs underline"
                    :aria-label="t('feedDetails.removeNamed', { name: etichettaCategoria(c) })"
                    @click="togliCategoria(i)"
                  >
                    {{ t('feedDetails.remove') }}
                  </button>
                </li>
              </ul>
              <div
                v-if="podcastCategorie.length < MAX_CATEGORIE"
                class="flex flex-wrap items-end gap-2"
              >
                <BaseField v-slot="{ id }" :label="t('show.card.appleCategory')">
                  <BaseSelect
                    :id="id"
                    v-model="nuovaPrincipale"
                    :options="[{ value: '', label: t('show.card.choose') }, ...principaliApple]"
                  />
                </BaseField>
                <BaseField
                  v-if="sottoDisponibili.length"
                  v-slot="{ id }"
                  :label="t('show.card.subcategory')"
                >
                  <BaseSelect
                    :id="id"
                    v-model="nuovaSotto"
                    :options="[{ value: '', label: t('show.card.none') }, ...sottoDisponibili]"
                  />
                </BaseField>
                <BaseButton :disabled="!nuovaPrincipale" @click="aggiungiCategoria">
                  {{ t('show.card.add') }}
                </BaseButton>
              </div>
            </div>

            <label class="flex items-start gap-2">
              <input v-model="podcastEsplicito" type="checkbox" class="mt-1" />
              <span>
                {{ t('show.card.explicit') }}
                <span class="block text-sm text-[var(--testo-tenue)]">
                  {{ t('show.card.explicitHint') }}
                </span>
              </span>
            </label>

            <!-- ── Websites ── -->
            <div class="flex flex-col gap-2">
              <p class="font-medium">{{ t('show.card.websites') }}</p>
              <p class="text-sm text-[var(--testo-tenue)]">{{ t('show.card.websitesHint') }}</p>
              <ul v-if="podcastSiti.length" class="flex flex-col gap-1 text-sm">
                <li
                  v-for="s in podcastSiti"
                  :key="s"
                  class="superficie flex items-center gap-2 rounded-xl border px-3 py-2"
                >
                  <BaseBadge>{{ etichettaSito(s) }}</BaseBadge>
                  <code class="min-w-0 flex-1 truncate text-xs">{{ s }}</code>
                  <BaseButton size="sm" variant="fantasma" @click="togliSito(s)">
                    {{ t('feedDetails.remove') }}
                  </BaseButton>
                </li>
              </ul>
              <div class="flex flex-wrap items-end gap-2">
                <div class="min-w-64 flex-1">
                  <BaseField v-slot="{ id, describedBy }" :label="t('show.card.addWebsite')">
                    <BaseInput
                      :id="id"
                      v-model="nuovoSito"
                      placeholder="https://… / podcasts.apple.com/…"
                      :described-by="describedBy"
                      @keydown.enter.prevent="aggiungiSito"
                    />
                  </BaseField>
                </div>
                <BaseButton :disabled="!nuovoSito.trim()" @click="aggiungiSito">
                  {{ t('show.card.add') }}
                </BaseButton>
              </div>
            </div>

            <!-- ── Authors ── -->
            <div class="flex flex-col gap-2">
              <p class="font-medium">{{ t('show.card.authors') }}</p>
              <p class="text-sm text-[var(--testo-tenue)]">{{ t('show.card.authorsHint') }}</p>
              <ul v-if="podcastAutori.length" class="flex flex-col gap-1 text-sm">
                <li
                  v-for="a in podcastAutori"
                  :key="a.pubkey"
                  class="superficie flex items-center gap-2 rounded-xl border px-3 py-2"
                >
                  <code class="min-w-0 flex-1 truncate text-xs">{{ toNpub(a.pubkey) }}</code>
                  <BaseBadge>{{ a.role }}</BaseBadge>
                  <BaseButton size="sm" variant="fantasma" @click="togliAutorePodcast(a.pubkey)">
                    {{ t('feedDetails.remove') }}
                  </BaseButton>
                </li>
              </ul>
              <div class="flex flex-wrap items-end gap-2">
                <div class="min-w-64 flex-1">
                  <BaseField v-slot="{ id, describedBy }" :label="t('show.card.authorKey')">
                    <BaseInput
                      :id="id"
                      v-model="nuovoAutore"
                      placeholder="npub1…"
                      :described-by="describedBy"
                    />
                  </BaseField>
                </div>
                <BaseField v-slot="{ id }" :label="t('show.card.role')">
                  <BaseSelect :id="id" v-model="nuovoRuolo" :options="ruoli" />
                </BaseField>
                <BaseButton :disabled="!nuovoAutore.trim()" @click="aggiungiAutorePodcast">
                  {{ t('show.card.add') }}
                </BaseButton>
              </div>
              <BaseAlert v-if="erroreAutorePodcast" tono="pericolo">
                {{ erroreAutorePodcast }}
              </BaseAlert>
            </div>

            <MediaSchedaFeed
              v-model:autore="podcastAutoreFeed"
              v-model:tipo="podcastTipo"
              v-model:valore="podcastValore"
              v-model:finanziamenti="podcastFinanziamenti"
              v-model:persone="podcastPersone"
              :nome-profilo="profiloProprio.nome"
            />

            <p class="text-sm text-[var(--testo-tenue)]">
              <template v-if="podcastFeedUrl">
                {{ t('show.card.feedAddress', { url: podcastFeedUrl }) }}
              </template>
              <template v-else>{{ t('show.card.noFeedAddress') }}</template>
              <NuxtLink to="/podcast/feed" class="text-[var(--link)] underline">
                {{ t('podcast.tabs.feed') }}
              </NuxtLink>
              <span class="block">
                podcast:guid:
                <code v-if="podcastGuid">{{ podcastGuid }}</code>
                <template v-else>{{ t('show.card.guidLater') }}</template>
              </span>
            </p>

            <EventTagAggiuntivi
              v-model="tagExtraPodcast"
              :nomi-del-form="nomiDelFormPodcast"
              :da-evento-esistente="haPodcast"
            />

            <EventPreview
              :template="
                bozzaPodcast.firmato.value ? bozzaPodcast.template.value : anteprimaPodcast
              "
              :firmato="bozzaPodcast.firmato.value"
              chiuso
            />

            <PublishBar
              :bozza="bozzaPodcast"
              :componi="componiPodcast"
              :disabled="!podcastCompleto"
              :label="t('show.card.signPublish')"
              @restart="bozzaPodcast.azzera()"
            >
              <BaseButton
                v-if="schedaDaRidistribuire"
                variant="fantasma"
                :loading="ridistribuzionePodcast.inCorso.value"
                :title="t('show.card.redistributeInfo')"
                @click="ridistribuisciPodcast"
              >
                {{ t('show.card.redistribute') }}
              </BaseButton>
            </PublishBar>

            <p
              v-if="ridistribuzionePodcast.esiti.value.length"
              class="text-sm text-[var(--testo-tenue)]"
            >
              {{ t('show.card.title') }}:
              {{ ridistribuzionePodcast.riga(ridistribuzionePodcast.esiti.value[0]!) }}.
            </p>
            <BaseAlert v-if="ridistribuzionePodcast.errore.value" tono="pericolo">
              {{ ridistribuzionePodcast.errore.value }}
            </BaseAlert>
            <PublishResult
              v-if="bozzaPodcast.invio.esito.value"
              :esito="bozzaPodcast.invio.esito.value"
            />
          </form>
        </BaseCard>
      </div>

      <!-- ── Side: cover and authorship ── -->
      <div class="flex flex-col gap-6">
        <BaseCard v-if="!serveSceltaChiave && !altroPodcast" id="fix-copertina-quadrata">
          <MediaCopertinaQuadrata
            v-model="podcastImmagine"
            :label="t('show.card.cover')"
            required
            :hint="t('show.card.coverHint')"
          />
          <BaseAlert v-if="copertinaAltrove" tono="avviso" class="mt-3">
            {{ t('show.card.coverElsewhere', { host: copertinaAltrove }) }}
          </BaseAlert>
        </BaseCard>

        <BaseCard :title="t('show.author.title')" :subtitle="t('show.author.subtitle')">
          <form class="flex flex-col gap-4" @submit.prevent>
            <ul v-if="podcastDiCuiSonoAutore.length" class="flex flex-col gap-1 text-sm">
              <li
                v-for="p in podcastDiCuiSonoAutore"
                :key="p"
                class="superficie flex items-center gap-2 rounded-xl border px-3 py-2"
              >
                <code class="min-w-0 flex-1 truncate text-xs">{{ toNpub(p) }}</code>
                <BaseButton size="sm" variant="fantasma" @click="togliPodcast(p)">
                  {{ t('feedDetails.remove') }}
                </BaseButton>
              </li>
            </ul>
            <p v-else class="text-sm text-[var(--testo-tenue)]">{{ t('show.author.none') }}</p>

            <BaseField
              v-slot="{ id, describedBy }"
              :label="t('show.author.add')"
              :info="t('show.author.addInfo')"
            >
              <BaseInput
                :id="id"
                v-model="nuovoPodcast"
                placeholder="npub1…"
                :described-by="describedBy"
              />
            </BaseField>
            <BaseButton class="w-fit" :disabled="!nuovoPodcast.trim()" @click="aggiungiPodcast">
              {{ t('show.card.add') }}
            </BaseButton>
            <BaseAlert v-if="erroreAutore" tono="pericolo">{{ erroreAutore }}</BaseAlert>

            <EventTagAggiuntivi
              v-model="tagExtraAutore"
              :nomi-del-form="nomiDelFormAutore"
              :da-evento-esistente="podcastDiCuiSonoAutore.length > 0"
            />

            <PublishBar
              :bozza="bozzaAutore"
              :componi="componiAutore"
              :disabled="!podcastDiCuiSonoAutore.length"
              :label="t('show.author.confirm')"
              @restart="bozzaAutore.azzera()"
            />
            <PublishResult
              v-if="bozzaAutore.invio.esito.value"
              :esito="bozzaAutore.invio.esito.value"
            />
          </form>
        </BaseCard>
      </div>
    </div>
  </ClientOnly>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
@media (max-width: 1100px) {
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
