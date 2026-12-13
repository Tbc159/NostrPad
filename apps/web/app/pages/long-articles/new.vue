<script setup lang="ts">
import {
  getKindDefinition,
  slugFromTitle,
  type ArticleParsed,
  type NostrEvent,
} from '@nmc/nostr-core'

import type { BozzaArticolo } from '~/composables/useBozzeLocali'
import type { BozzaRemota } from '~/composables/useBozzeRemote'

const { t } = useI18n()
const unlock = useUnlock()
useHead({ title: () => `${t('articles.write')} · ${t('brand')}` })

const identita = useIdentity()
const bozza = useEventDraft()
const bozzeLocali = useBozzeLocali()
const bozzeRemote = useBozzeRemote()
const esistente = useEventoEsistente()
const rotta = useRoute()

const titolo = ref('')
const sommario = ref('')
const immagine = ref('')
const hashtag = ref('')
const contenuto = ref('')
const identificatore = ref('')
/** The date of the first publication, when an existing article is being edited. */
const primaPubblicazione = ref<number | null>(null)
/** True when the identifier was written by hand and the title is no longer to be followed. */
const identificatoreManuale = ref(false)

/*
 * The identifier follows the title until the user touches it. Changing it
 * after the first publication does **not** edit the article: it creates a new
 * one, because on an addressable event it is the `d` tag that says which
 * version is being replaced.
 */
watch(titolo, (nuovo) => {
  if (!identificatoreManuale.value) identificatore.value = slugFromTitle(nuovo)
})

const statistiche = computed(() => statisticheTesto(contenuto.value))

const listaHashtag = computed(() => hashtagDalCampo(hashtag.value))

const puoComporre = computed(
  () => titolo.value.trim() !== '' && contenuto.value.trim() !== '' && identificatore.value !== '',
)

const modifica = computed(() => primaPubblicazione.value !== null)

/**
 * The identifier of the article as it stands on the relays: found there on
 * reopening, or just published from this page. `null` for an article never
 * published — a draft does not count, whatever date it carries.
 */
const dSuiRelay = ref<string | null>(null)

/**
 * True when publishing replaces an article readers can already see: the same
 * identifier as the one on the relays. Only then does the page speak of
 * editing and of republishing. A draft never published «publishes», and a
 * changed identifier makes a new article, not a new version of the old one.
 */
const ripubblicazione = computed(
  () => dSuiRelay.value !== null && dSuiRelay.value === identificatore.value,
)

/** The article's tags that this form does not write, kept to the letter. */
const nomiDelForm = ['d', 'title', 'summary', 'image', 'published_at', 't', 'client']
const conservati = useTagConservati(nomiDelForm)
const tagExtra = conservati.tags

/** The article these fields make, as the kind's definition takes it. */
const input = computed(() => ({
  content: contenuto.value,
  identifier: identificatore.value,
  title: titolo.value.trim(),
  ...(sommario.value.trim() ? { summary: sommario.value.trim() } : {}),
  ...(immagine.value.trim() ? { image: immagine.value.trim() } : {}),
  ...(listaHashtag.value.length ? { hashtags: listaHashtag.value } : {}),
  ...(primaPubblicazione.value !== null ? { publishedAt: primaPubblicazione.value } : {}),
}))

/**
 * What the user can change in the form, in one string: it tells whether the
 * fields still say what was opened, or what was published.
 *
 * The first publication is left out on purpose: it is set by the client
 * after the article goes out, and it is not a change of the user's.
 */
const statoForm = computed(() =>
  JSON.stringify([
    titolo.value.trim(),
    sommario.value.trim(),
    immagine.value.trim(),
    listaHashtag.value,
    contenuto.value,
    identificatore.value,
    tagExtra.value,
  ]),
)

/** The event as it would go out now, for the preview under the form. */
const anteprima = computed(() =>
  titolo.value.trim()
    ? bozza.prova(getKindDefinition(30023), input.value, { aggiuntivi: tagExtra.value })
    : null,
)

/** The form as it was when «Sign and publish» was pressed. */
const statoInviato = ref('')

/**
 * True when the fields have changed since the last publication: the
 * correction goes out from here, with the same button, instead of emptying
 * the form with «another».
 */
const modificatoDopo = computed(
  () => bozza.pubblicato.value && statoForm.value !== statoInviato.value,
)

/** False only while the form still holds exactly what has just gone out. */
const inLavorazione = computed(() => !bozza.pubblicato.value || modificatoDopo.value)

function componi(): boolean {
  const definizione = getKindDefinition(30023)
  if (!definizione) {
    bozza.errore.value = t('articles.noKind')
    return false
  }
  statoInviato.value = statoForm.value
  return bozza.costruisci(definizione, input.value, { aggiuntivi: tagExtra.value })
}

/** After a publication: an empty form for the next article. */
function nuovo(): void {
  titolo.value = ''
  sommario.value = ''
  immagine.value = ''
  hashtag.value = ''
  contenuto.value = ''
  identificatore.value = ''
  identificatoreManuale.value = false
  primaPubblicazione.value = null
  conservati.azzera()
  bozza.azzera()
  versioni.value = []
  fonteAperta.value = null
  trovate = {}
  identificatoreAperto = ''
  dSuiRelay.value = null
  bozzeTolte.value = false
  void navigateTo('/long-articles/new', { replace: true })
}

const salvato = ref(false)
function salvaBozza(): void {
  if (!identificatore.value) {
    bozza.errore.value = t('articles.needTitle')
    return
  }
  bozzeLocali.salva({
    identifier: identificatore.value,
    title: titolo.value,
    summary: sommario.value,
    image: immagine.value,
    hashtag: hashtag.value,
    content: contenuto.value,
    ...(primaPubblicazione.value !== null ? { publishedAt: primaPubblicazione.value } : {}),
    ...(tagExtra.value.length ? { tagExtra: tagExtra.value.map((tag) => [...tag]) } : {}),
  })
  salvato.value = true
  setTimeout(() => (salvato.value = false), 2500)
}

/**
 * Saves the encrypted draft to the private relay (NIP-37).
 *
 * Unlike the local draft, this one follows you to another device. The content
 * is encrypted to yourself, so it stays unreadable on the relay: it is the
 * substantial difference from the old kind 30024, which ended up there in the
 * clear.
 */
const salvataggioRemoto = ref(false)
async function salvaBozzaRemota(): Promise<void> {
  if (!identificatore.value) {
    bozza.errore.value = t('articles.needTitle')
    return
  }
  salvataggioRemoto.value = true
  try {
    const definizione = getKindDefinition(30023)
    if (!definizione) return
    // The article's template is built but not signed: what is being saved is
    // work in progress, not a definitive event.
    const costruito = definizione.build(input.value, {
      pubkey: identita.pubkey ?? '',
      now: Math.floor(Date.now() / 1000),
    })
    const template = templatePerBozza(costruito, tagExtra.value, modifica.value)
    await bozzeRemote.salva(identificatore.value, template)
  } catch (e) {
    bozza.errore.value = e instanceof Error ? e.message : String(e)
  } finally {
    salvataggioRemoto.value = false
  }
}

// --- Reopening ---------------------------------------------------------------

/** The versions of the article being reopened, newest first. */
const versioni = ref<VersioneArticolo[]>([])
/** Which of them is in the form. */
const fonteAperta = ref<FonteArticolo | null>(null)
/** The versions themselves, to open the others on request. */
let trovate: { locale?: BozzaArticolo; cifrata?: BozzaRemota; pubblicata?: NostrEvent } = {}
/** The identifier the page was opened with. */
let identificatoreAperto = ''
/** The form as it was just after opening a version. */
const statoCaricato = ref('')

const versioneAperta = computed(
  () => versioni.value.find((v) => v.fonte === fonteAperta.value) ?? null,
)
const altreVersioni = computed(() => versioni.value.filter((v) => v.fonte !== fonteAperta.value))
const superata = computed(() =>
  versioneAperta.value ? bozzaSuperata(versioneAperta.value, versioni.value) : false,
)
const piuRecente = computed(() =>
  versioneAperta.value ? bozzaPiuRecente(versioneAperta.value, versioni.value) : false,
)

const NOMI_FONTE: Record<FonteArticolo, string> = {
  locale: 'articles.versions.local',
  cifrata: 'articles.versions.encrypted',
  pubblicata: 'articles.versions.published',
}
const nomeVersione = (v: VersioneArticolo): string => t(NOMI_FONTE[v.fonte])
const quandoVersione = (v: VersioneArticolo): string => tempoRelativo(new Date(v.quando * 1000))

/** The data of an article, as the kind's definition builds it back. */
function inputDa(dati: ArticleParsed) {
  return {
    content: dati.content,
    identifier: dati.identifier,
    title: dati.title ?? '',
    ...(dati.summary ? { summary: dati.summary } : {}),
    ...(dati.image ? { image: dati.image } : {}),
    ...(dati.hashtags.length ? { hashtags: dati.hashtags } : {}),
    ...(dati.publishedAt !== undefined ? { publishedAt: dati.publishedAt } : {}),
  }
}

/**
 * The first publication. The published article's, when the relays have it:
 * it is the one readers have seen, and a draft may carry none or an old one.
 */
function primaPubblicazioneDa(daBozza?: number): number | null {
  const p = trovate.pubblicata
  if (!p) return daBozza ?? null
  const dichiarata = Number.parseInt(p.tags.find((tag) => tag[0] === 'published_at')?.[1] ?? '', 10)
  return Number.isFinite(dichiarata) && dichiarata > 0 ? dichiarata : p.created_at
}

/** Puts an article's data in the form. */
function riempi(dati: ArticleParsed, prima: number | null): void {
  titolo.value = dati.title ?? ''
  sommario.value = dati.summary ?? ''
  immagine.value = dati.image ?? ''
  hashtag.value = hashtagPerCampo(dati.hashtags)
  contenuto.value = dati.content
  identificatore.value = dati.identifier
  // From here on the identifier must no longer follow the title: changing it
  // would create a new article instead of replacing this one.
  identificatoreManuale.value = true
  primaPubblicazione.value = prima
}

/** Reads an event — published, or rebuilt from a draft — and puts it in the form. */
function apriEvento(evento: NostrEvent, prima: (dati: ArticleParsed) => number | null): boolean {
  const definizione = getKindDefinition(30023)
  if (!definizione) return false
  try {
    const dati = definizione.parse(evento) as ArticleParsed
    riempi(dati, prima(dati))
    conservati.fotografa(definizione, evento, inputDa(dati))
    return true
  } catch (e) {
    esistente.errore.value = t('articles.unreadable', {
      reason: e instanceof Error ? e.message : String(e),
    })
    return false
  }
}

function apriBozzaLocale(b: BozzaArticolo): boolean {
  titolo.value = b.title
  sommario.value = b.summary
  immagine.value = b.image
  hashtag.value = b.hashtag
  contenuto.value = b.content
  identificatore.value = b.identifier
  identificatoreManuale.value = true
  primaPubblicazione.value = primaPubblicazioneDa(b.publishedAt)
  if (b.tagExtra) {
    conservati.tags.value = b.tagExtra.map((tag) => [...tag])
  } else if (trovate.pubblicata) {
    // A draft saved before its tags were kept: the published article still
    // has them, and taking them from there loses nothing.
    const definizione = getKindDefinition(30023)
    if (definizione) {
      try {
        const dati = definizione.parse(trovate.pubblicata) as ArticleParsed
        conservati.fotografa(definizione, trovate.pubblicata, inputDa(dati))
      } catch {
        // An unreadable article: the draft opens without them.
      }
    }
  }
  return true
}

/** Reopens an encrypted draft, decrypted when the list was loaded. */
function apriBozzaCifrata(b: BozzaRemota): boolean {
  const template = bozzeRemote.apri(b)
  if (!template) return false
  // The template is not signed: a fictitious event is built so it can be
  // interpreted by the definition, which works on complete events.
  const fittizio = { ...template, id: '', pubkey: identita.pubkey ?? '', sig: '' } as NostrEvent
  return apriEvento(fittizio, (dati) => primaPubblicazioneDa(dati.publishedAt))
}

function apriPubblicata(evento: NostrEvent): boolean {
  // The first publication is kept: it is what tells a correction from a
  // republication, and without it the article would climb other people's feeds.
  return apriEvento(evento, (dati) => dati.publishedAt ?? evento.created_at)
}

/**
 * Puts one of the versions found in the form.
 *
 * Asks first when the form holds changes not saved anywhere: switching would
 * throw them away.
 */
function apriVersione(fonte: FonteArticolo, chiedi = true): void {
  if (chiedi && statoForm.value !== statoCaricato.value) {
    if (!window.confirm(t('articles.versions.discard'))) return
  }
  conservati.azzera()
  esistente.errore.value = null
  let aperta = false
  if (fonte === 'locale' && trovate.locale) aperta = apriBozzaLocale(trovate.locale)
  else if (fonte === 'cifrata' && trovate.cifrata) aperta = apriBozzaCifrata(trovate.cifrata)
  else if (fonte === 'pubblicata' && trovate.pubblicata) aperta = apriPubblicata(trovate.pubblicata)
  if (!aperta) return
  fonteAperta.value = fonte
  bozza.azzera()
  statoCaricato.value = statoForm.value
}

/**
 * Reopens an article: its drafts and the published version are all looked
 * for, and the most recent goes in the form.
 *
 * The draft used to win just by existing, without looking at dates: one left
 * in this browser hid an edit made later from another device, and publishing
 * it undid that edit. Now the dates decide, and the other versions stay one
 * click away. «Resume» on a draft in the list asks for that draft with `da`,
 * and gets it, with a warning when the article has changed since.
 */
async function riapri(d: string, preferita?: FonteArticolo): Promise<void> {
  identificatoreAperto = d
  // The encrypted drafts come from an asynchronous load: we wait for it to
  // finish, otherwise a draft that is arriving would come out non-existent.
  await bozzeRemote.pronte
  const locale = bozzeLocali.bozze.value.find((b) => b.identifier === d)
  const cifrata = bozzeRemote.bozze.value.find((b) => b.identificatore === d && b.template)
  const pubblicata = await esistente.perCoordinata(30023, d)
  // A draft never published is not a failure: the relays have nothing yet.
  if (!pubblicata && (locale || cifrata)) esistente.errore.value = null
  dSuiRelay.value = pubblicata ? d : null

  trovate = {
    ...(locale ? { locale } : {}),
    ...(cifrata ? { cifrata } : {}),
    ...(pubblicata ? { pubblicata } : {}),
  }
  versioni.value = ordinaVersioni([
    ...(locale
      ? [{ fonte: 'locale' as const, quando: Math.floor(locale.salvataAlle / 1000) }]
      : []),
    ...(cifrata ? [{ fonte: 'cifrata' as const, quando: cifrata.aggiornataAl }] : []),
    ...(pubblicata ? [{ fonte: 'pubblicata' as const, quando: pubblicata.created_at }] : []),
  ])

  const scelta =
    versioni.value.find((v) => v.fonte === preferita)?.fonte ?? versioni.value[0]?.fonte
  if (scelta) apriVersione(scelta, false)
}

// Arriving from "edit" in the list, the fields are prefilled from the query.
onMounted(() => {
  const d = rotta.query.d
  const da = rotta.query.da
  const preferita = da === 'locale' || da === 'cifrata' || da === 'pubblicata' ? da : undefined
  if (typeof d === 'string' && d) void riapri(d, preferita)
})

// --- After a publication --------------------------------------------------------

/** True once the drafts of the article just published have been deleted. */
const bozzeTolte = ref(false)
/** The encrypted draft being deleted: it takes one more signature. */
const togliendoCifrata = ref(false)

/**
 * Once the article is out, its drafts are deleted: kept, they would come back
 * the next time it is edited, and look like work still to publish.
 *
 * The draft that was opened goes too when the identifier has changed in the
 * meantime: its content is the one just published, under the new name.
 */
async function togliBozze(): Promise<void> {
  const nomi = new Set([identificatore.value])
  if (identificatoreAperto && fonteAperta.value !== 'pubblicata') nomi.add(identificatoreAperto)

  const locali = bozzeLocali.bozze.value.filter((b) => nomi.has(b.identifier))
  for (const b of locali) bozzeLocali.elimina(b.identifier)

  const cifrate = bozzeRemote.bozze.value.filter(
    (b) => b.identificatore !== null && nomi.has(b.identificatore),
  )
  let tutte = true
  if (cifrate.length) {
    togliendoCifrata.value = true
    try {
      for (const b of cifrate) tutte = (await bozzeRemote.elimina(b)) && tutte
    } finally {
      togliendoCifrata.value = false
    }
  }

  if (locali.length || cifrate.length) bozzeTolte.value = tutte
  // The drafts are gone: the version just published is the only one.
  trovate = {}
  versioni.value = []
}

watch(
  () => bozza.pubblicato.value,
  (pubblicato) => {
    if (!pubblicato) return
    // The article is out: from now on the form edits it. The identifier stops
    // following the title — a typo fixed in the title would otherwise make a
    // second article — and the first publication is the one just signed.
    identificatoreManuale.value = true
    dSuiRelay.value = bozza.firmato.value?.tags.find((tag) => tag[0] === 'd')?.[1] ?? null
    if (primaPubblicazione.value === null) {
      const firmata = bozza.firmato.value?.tags.find((tag) => tag[0] === 'published_at')?.[1]
      const data = Number.parseInt(firmata ?? '', 10)
      primaPubblicazione.value = Number.isFinite(data) ? data : Math.floor(Date.now() / 1000)
    }
    void togliBozze()
  },
)
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-3xl font-bold tracking-tight">
          {{ ripubblicazione ? t('articles.editTitle') : t('articles.new') }}
        </h1>
        <p class="mt-1 text-[var(--testo-tenue)]">{{ t('articles.editorLead') }}</p>
      </div>
      <BaseButton to="/long-articles">← {{ t('nav.longArticles') }}</BaseButton>
    </div>

    <ClientOnly>
      <div
        v-if="esistente.caricamento.value"
        class="superficie h-16 animate-pulse rounded-[var(--raggio)] border"
      />
      <BaseAlert v-if="esistente.errore.value" tono="pericolo">
        {{ esistente.errore.value }}
      </BaseAlert>

      <!--
        More than one version of the article: the form holds the one named
        here, the others open with a click. Amber when the draft in hand is
        older than what readers see — publishing it would undo the edits made
        since.
      -->
      <BaseAlert v-if="versioneAperta && altreVersioni.length" :tono="superata ? 'avviso' : 'info'">
        <div class="flex flex-col gap-2">
          <p class="font-semibold">{{ t('articles.versions.title') }}</p>
          <p>
            {{
              t('articles.versions.current', {
                version: nomeVersione(versioneAperta),
                when: quandoVersione(versioneAperta),
              })
            }}
            <template v-if="superata">{{ t('articles.versions.olderDraft') }}</template>
            <template v-else-if="piuRecente">{{ t('articles.versions.newerDraft') }}</template>
          </p>
          <div class="flex flex-wrap gap-2">
            <BaseButton
              v-for="v in altreVersioni"
              :key="v.fonte"
              size="sm"
              @click="apriVersione(v.fonte)"
            >
              {{
                t('articles.versions.open', { version: nomeVersione(v), when: quandoVersione(v) })
              }}
            </BaseButton>
          </div>
        </div>
      </BaseAlert>
    </ClientOnly>

    <div class="split">
      <div class="flex min-w-0 flex-col gap-6">
        <BaseCard>
          <form class="flex flex-col gap-4" @submit.prevent>
            <BaseField v-slot="{ id, describedBy }" :label="t('articles.title')" required>
              <BaseInput :id="id" v-model="titolo" :described-by="describedBy" />
            </BaseField>

            <div class="grid gap-4 sm:grid-cols-2">
              <BaseField
                v-slot="{ id, describedBy }"
                :label="t('articles.identifier')"
                :info="t('articles.identifierInfo')"
              >
                <BaseInput
                  :id="id"
                  v-model="identificatore"
                  :described-by="describedBy"
                  @input="identificatoreManuale = true"
                />
              </BaseField>
              <BaseField
                v-slot="{ id, describedBy }"
                label="Hashtag"
                :info="t('articles.hashtagHint')"
              >
                <BaseInput
                  :id="id"
                  v-model="hashtag"
                  placeholder="podcast, nostr"
                  :described-by="describedBy"
                />
              </BaseField>
            </div>

            <BaseField
              v-slot="{ id, describedBy }"
              :label="t('articles.summary')"
              :info="t('articles.summaryHint')"
            >
              <BaseInput :id="id" v-model="sommario" :described-by="describedBy" />
            </BaseField>

            <!--
              The editor writes formatted and produces Markdown: the symbols need
              not be known, but the source stays visible and editable from the
              «Markdown» button. The HTML that appears in the area goes through
              renderMarkdown, hence through DOMPurify: the sanitising is needed
              here too, where NIP-23 forbids HTML, because that prohibition binds
              the writer and not whoever reads back a text that may come from
              another source.
            -->
            <EditorTesto v-model="contenuto" :righe="18" />

            <p class="-mt-2 text-xs text-[var(--testo-tenue)]">
              {{ t('articles.stats', { words: statistiche.parole, minutes: statistiche.minuti }) }}
            </p>

            <EventTagAggiuntivi
              v-model="tagExtra"
              :nomi-del-form="nomiDelForm"
              :da-evento-esistente="dSuiRelay !== null"
            />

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
              :disabled="!puoComporre"
              :label="ripubblicazione ? t('articles.signAndRepublish') : ''"
              :ripubblica="modificatoDopo"
              @restart="nuovo"
            >
              <BaseButton v-if="inLavorazione" @click="salvaBozza">
                {{ salvato ? t('articles.draftSaved') : t('articles.saveLocal') }}
              </BaseButton>
            </PublishBar>

            <ClientOnly>
              <div v-if="inLavorazione" class="flex flex-wrap items-center gap-2">
                <BaseButton
                  size="sm"
                  :loading="salvataggioRemoto || bozzeRemote.invio.inCorso.value"
                  :disabled="!bozzeRemote.disponibili.value || bozzeRemote.senzaDestinazione.value"
                  @click="salvaBozzaRemota"
                >
                  <AppIcon name="lock" :size="16" />
                  {{ t('articles.saveEncrypted') }}
                </BaseButton>
                <span
                  v-if="bozzeRemote.senzaDestinazione.value"
                  class="text-sm text-[var(--testo-tenue)]"
                >
                  {{ t('articles.needDraftRelayShort') }}
                  <NuxtLink to="/settings" class="underline">{{ t('nav.settings') }}</NuxtLink>
                </span>
                <span
                  v-else-if="!bozzeRemote.disponibili.value && identita.autenticato"
                  class="flex flex-wrap items-center gap-2 text-sm text-[var(--testo-tenue)]"
                >
                  {{ identita.bloccata ? t('unlock.forDrafts') : identita.motivoNonCifrabile }}
                  <BaseButton v-if="identita.bloccata" size="sm" @click="unlock.ask()">
                    {{ t('settings.identity.unlock') }}
                  </BaseButton>
                </span>
              </div>
              <BaseAlert v-if="bozzeRemote.errore.value" tono="pericolo">
                {{ bozzeRemote.errore.value }}
              </BaseAlert>
            </ClientOnly>
          </form>
        </BaseCard>

        <ClientOnly>
          <BaseCard v-if="bozza.invio.esito.value" :title="t('compose.result')">
            <div class="flex flex-col gap-3">
              <PublishResult :esito="bozza.invio.esito.value" />
              <p
                v-if="togliendoCifrata"
                class="text-sm text-[var(--testo-tenue)]"
                aria-live="polite"
              >
                {{ t('articles.removingEncrypted') }}
              </p>
              <BaseAlert v-else-if="bozzeTolte" tono="successo">
                {{ t('articles.draftsRemoved') }}
              </BaseAlert>
            </div>
          </BaseCard>
        </ClientOnly>
      </div>

      <div class="flex min-w-0 flex-col gap-6">
        <BaseCard>
          <MediaCampoImmagine
            v-model="immagine"
            :label="t('articles.cover')"
            :hint="t('articles.coverHint')"
            proporzione="16/9"
            misura="1600 × 900"
          />
        </BaseCard>
      </div>
    </div>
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
/*
 * Minimal styles for the rendered text. We do not use a typographic plugin:
 * five rules are needed here, and one more dependency would then have to be
 * kept aligned with the rest of the theme.
 */
.prose-nmc :deep(h1),
.prose-nmc :deep(h2),
.prose-nmc :deep(h3) {
  font-weight: 600;
  margin: 1.2em 0 0.5em;
  line-height: 1.3;
}
.prose-nmc :deep(h1) {
  font-size: 1.5em;
}
.prose-nmc :deep(h2) {
  font-size: 1.25em;
}
.prose-nmc :deep(p) {
  margin: 0.8em 0;
  line-height: 1.7;
}
.prose-nmc :deep(ul),
.prose-nmc :deep(ol) {
  margin: 0.8em 0;
  padding-left: 1.4em;
  list-style: revert;
}
.prose-nmc :deep(a) {
  text-decoration: underline;
}
.prose-nmc :deep(code) {
  font-family: ui-monospace, monospace;
  font-size: 0.9em;
}
.prose-nmc :deep(pre) {
  overflow-x: auto;
  padding: 0.8em;
  border-radius: 0.5rem;
  background: var(--sfondo-alt);
}
.prose-nmc :deep(blockquote) {
  border-left: 3px solid var(--bordo-forte);
  padding-left: 1em;
  margin: 0.8em 0;
  color: var(--testo-tenue);
}
.prose-nmc :deep(img) {
  max-width: 100%;
  border-radius: 0.5rem;
}
</style>
