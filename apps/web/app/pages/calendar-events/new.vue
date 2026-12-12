<script setup lang="ts">
import {
  availableTimezones,
  formatInTimezone,
  getKindDefinition,
  localTimezone,
  newCalendarIdentifier,
  normalizeHashtag,
  unixToZoned,
  zonedToUnix,
} from '@nmc/nostr-core'

const bozza = useEventDraft()
const esistente = useEventoEsistente()
const rotta = useRoute()

/** True when an already published event is being reopened. */
const modifica = ref(false)

const { t } = useI18n()
useHead({
  title: () =>
    `${modifica.value ? t('calendar.editEvent') : t('calendar.newEvent')} · ${t('brand')}`,
})

/** All day → kind 31922, with a time → kind 31923. */
const tuttoIlGiorno = ref(false)

const identificatore = ref(newCalendarIdentifier())
const titolo = ref('')
const descrizione = ref('')
const sommario = ref('')
const luogo = ref('')
const immagine = ref('')
const partecipanti = ref('')

/*
 * The hashtags are a list, not a line of text.
 *
 * Split on spaces, another client's «Food & drink» category became three tags
 * — «food», «&», «drink» — and the event went back to the relays worse than
 * it had arrived. As separate items there is nothing to split: the ones read
 * stay as they were, and only the ones written here go through the lower-case
 * convention.
 */
const hashtag = ref<string[]>([])
const nuovoHashtag = ref('')

function aggiungiHashtag(): void {
  const pulito = normalizeHashtag(nuovoHashtag.value)
  if (pulito && !hashtag.value.includes(pulito)) hashtag.value = [...hashtag.value, pulito]
  nuovoHashtag.value = ''
}
const togliHashtag = (v: string): void => {
  hashtag.value = hashtag.value.filter((h) => h !== v)
}

/*
 * The tags this form does not write: read from the event when it is reopened
 * and republished with it. It holds for another client's colours and
 * coordinates, but also for what the kind could write and the form does not
 * pass it — `g`, `r`, `a`, the participants' roles.
 */
const conservati = useTagConservati(() => nomiDelForm.value)
const tagExtra = conservati.tags

const dataInizio = ref('')
const oraInizio = ref('09:00')
const dataFine = ref('')
const oraFine = ref('10:00')
const fuso = ref('UTC')
const conFine = ref(true)

onMounted(async () => {
  // The device's zone is read in the browser alone: in SSR it would give the
  // server's, which has nothing to do with the user.
  fuso.value = localTimezone()
  const oggi = new Date().toISOString().slice(0, 10)
  dataInizio.value = oggi
  dataFine.value = oggi

  const d = rotta.query.d
  const kindRichiesto = Number(rotta.query.kind)
  if (typeof d === 'string' && d && (kindRichiesto === 31922 || kindRichiesto === 31923)) {
    await riapri(kindRichiesto, d)
  }
})

/**
 * Reopens a published event.
 *
 * The identifier is **not** regenerated: it is the `d` tag, and it is what
 * makes this a replacement instead of a new event. Changing it here would
 * leave the original lying about and create a second one.
 */
async function riapri(kind: number, d: string): Promise<void> {
  const trovato = await esistente.perCoordinata(kind, d)
  if (!trovato) return

  const definizione = getKindDefinition(kind)
  if (!definizione) return

  try {
    const dati = definizione.parse(trovato)
    modifica.value = true
    tuttoIlGiorno.value = kind === 31922
    identificatore.value = dati.identifier
    titolo.value = dati.title
    descrizione.value = dati.description
    sommario.value = dati.summary ?? ''
    luogo.value = dati.locations.join(', ')
    immagine.value = dati.image ?? ''
    partecipanti.value = dati.participants.map((p: { pubkey: string }) => p.pubkey).join(' ')
    hashtag.value = [...dati.hashtags]
    // The snapshot of the tags is taken now, on the event as it stands on the relays.
    conservati.fotografa(definizione, trovato, inputDa(dati, kind))

    if (kind === 31922) {
      dataInizio.value = dati.start
      conFine.value = dati.end !== undefined
      if (dati.end) dataFine.value = dati.end
      return
    }

    // The timestamp is an absolute instant: to put it back into the date and
    // time fields it has to be brought into the zone the event declared, not
    // the editor's. Otherwise reopening from Rome a meeting set in Tokyo would
    // show a time other than the one the organiser had written.
    fuso.value = dati.startTzid ?? localTimezone()
    const inizio = unixToZoned(dati.start, fuso.value)
    dataInizio.value = inizio.date
    oraInizio.value = inizio.time

    conFine.value = dati.end !== undefined
    if (dati.end !== undefined) {
      const fine = unixToZoned(dati.end, dati.endTzid ?? fuso.value)
      dataFine.value = fine.date
      oraFine.value = fine.time
    }
  } catch (e) {
    esistente.errore.value = t('calendar.unreadable', {
      reason: e instanceof Error ? e.message : String(e),
    })
  }
}

/** The day after an ISO date, staying on UTC so as not to slip. */
function giornoDopo(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/*
 * On a whole-day event NIP-52 defines the end as EXCLUSIVE: an end equal to
 * the start describes a duration of zero and is refused. The form corrects
 * itself instead of leaving the user in front of an error they did not cause.
 */
watch([tuttoIlGiorno, dataInizio, conFine], () => {
  if (!tuttoIlGiorno.value || !conFine.value || !dataInizio.value) return
  if (!dataFine.value || dataFine.value <= dataInizio.value) {
    dataFine.value = giornoDopo(dataInizio.value)
  }
})

const fusiDisponibili = computed(() => {
  const elenco = availableTimezones()
  const base = elenco.length ? elenco : ['UTC', 'Europe/Rome']
  return base.map((tz) => ({ value: tz, label: tz }))
})

const listaPartecipanti = computed(() =>
  partecipanti.value
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean),
)

/** A readable preview of the instant, to confirm the zone is the expected one. */
const anteprimaInizio = computed(() => {
  if (tuttoIlGiorno.value || !dataInizio.value) return null
  try {
    const unix = zonedToUnix(dataInizio.value, oraInizio.value, fuso.value)
    return {
      nelFuso: formatInTimezone(unix, fuso.value),
      quiDaTe: formatInTimezone(unix, localTimezone()),
      diverso: unixToZoned(unix, fuso.value).time !== unixToZoned(unix, localTimezone()).time,
    }
  } catch {
    return null
  }
})

const puoComporre = computed(() => titolo.value.trim() !== '' && dataInizio.value !== '')

/**
 * The input the form would produce starting from an event that was read.
 *
 * Only the snapshot of the tags needs it: it is the «what the kind would write
 * for this event», and the difference from the real event is the tags to keep.
 */
function inputDa(dati: Record<string, unknown>, kind: number): Record<string, unknown> {
  const d = dati as {
    identifier: string
    title: string
    description: string
    summary?: string
    image?: string
    locations: string[]
    hashtags: string[]
    start: number | string
    end?: number | string
    startTzid?: string
  }
  return {
    identifier: d.identifier,
    title: d.title,
    description: d.description,
    ...(d.summary ? { summary: d.summary } : {}),
    ...(d.image ? { image: d.image } : {}),
    ...(d.locations.length ? { location: d.locations } : {}),
    ...(d.hashtags.length ? { hashtags: d.hashtags } : {}),
    start: d.start,
    ...(d.end !== undefined ? { end: d.end } : {}),
    ...(kind === 31923 && d.startTzid ? { startTzid: d.startTzid } : {}),
  }
}

/** The names of the tags this form composes: the warning about duplicates needs them. */
const nomiDelForm = computed(() =>
  tuttoIlGiorno.value
    ? ['d', 'title', 'summary', 'image', 'location', 't', 'start', 'end', 'client']
    : [
        'd',
        'title',
        'summary',
        'image',
        'location',
        't',
        'start',
        'end',
        'D',
        'start_tzid',
        'client',
      ],
)

const kindScelto = computed(() => (tuttoIlGiorno.value ? 31922 : 31923))

/**
 * The event these fields make, as the kind's definition takes it. Throws when
 * a time does not exist in the chosen zone (a daylight-saving gap).
 */
function inputEvento(): Record<string, unknown> {
  const comune = {
    identifier: identificatore.value,
    title: titolo.value.trim(),
    description: descrizione.value,
    ...(sommario.value.trim() ? { summary: sommario.value.trim() } : {}),
    ...(luogo.value.trim() ? { location: luogo.value.trim() } : {}),
    ...(immagine.value.trim() ? { image: immagine.value.trim() } : {}),
    ...(listaPartecipanti.value.length ? { participants: listaPartecipanti.value } : {}),
    ...(hashtag.value.length ? { hashtags: hashtag.value } : {}),
  }
  if (tuttoIlGiorno.value) {
    return {
      ...comune,
      start: dataInizio.value,
      ...(conFine.value && dataFine.value ? { end: dataFine.value } : {}),
    }
  }
  const start = zonedToUnix(dataInizio.value, oraInizio.value, fuso.value)
  const end =
    conFine.value && dataFine.value
      ? zonedToUnix(dataFine.value, oraFine.value, fuso.value)
      : undefined
  return { ...comune, start, ...(end !== undefined ? { end } : {}), startTzid: fuso.value }
}

/** The event as it would go out now, for the preview under the form. */
const anteprima = computed(() => {
  if (!titolo.value.trim() || !dataInizio.value) return null
  try {
    return bozza.prova(getKindDefinition(kindScelto.value), inputEvento(), {
      aggiuntivi: tagExtra.value,
    })
  } catch {
    return null
  }
})

function componi(): boolean {
  const definizione = getKindDefinition(kindScelto.value)
  if (!definizione) {
    bozza.errore.value = t('calendar.noKind', { kind: kindScelto.value })
    return false
  }
  try {
    return bozza.costruisci(definizione, inputEvento(), { aggiuntivi: tagExtra.value })
  } catch (e) {
    bozza.errore.value = e instanceof Error ? e.message : String(e)
    return false
  }
}

function nuovo(): void {
  modifica.value = false
  esistente.errore.value = null
  identificatore.value = newCalendarIdentifier()
  titolo.value = ''
  descrizione.value = ''
  sommario.value = ''
  luogo.value = ''
  immagine.value = ''
  partecipanti.value = ''
  hashtag.value = []
  nuovoHashtag.value = ''
  conservati.azzera()
  bozza.azzera()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <h1 class="text-3xl font-bold tracking-tight">
        {{ modifica ? t('calendar.editEvent') : t('calendar.newEvent') }}
      </h1>
      <BaseButton to="/calendar-events">← {{ t('nav.calendarEvents') }}</BaseButton>
    </div>

    <ClientOnly>
      <div
        v-if="esistente.caricamento.value"
        class="superficie h-16 animate-pulse rounded-[var(--raggio)] border"
      />
      <BaseAlert v-if="esistente.errore.value" tono="pericolo">
        {{ esistente.errore.value }}
      </BaseAlert>
      <BaseAlert v-if="modifica" tono="info">
        {{ t('calendar.editing', { id: `${identificatore.slice(0, 8)}…` }) }}
      </BaseAlert>
    </ClientOnly>

    <div class="split">
      <div class="flex min-w-0 flex-col gap-6">
        <BaseCard>
          <form class="flex flex-col gap-5" @submit.prevent>
            <fieldset class="grid gap-3 sm:grid-cols-2">
              <legend class="sr-only">{{ t('calendar.type') }}</legend>
              <label class="opt" :class="{ on: tuttoIlGiorno }">
                <input v-model="tuttoIlGiorno" type="radio" :value="true" class="mt-1" />
                <span class="flex flex-col gap-1">
                  <strong>{{ t('calendar.onDate') }}</strong>
                  <span class="text-sm text-[var(--testo-tenue)]">
                    {{ t('calendar.kindDate') }}
                  </span>
                </span>
              </label>
              <label class="opt" :class="{ on: !tuttoIlGiorno }">
                <input v-model="tuttoIlGiorno" type="radio" :value="false" class="mt-1" />
                <span class="flex flex-col gap-1">
                  <strong>{{ t('calendar.withTime') }}</strong>
                  <span class="text-sm text-[var(--testo-tenue)]">
                    {{ t('calendar.kindTime') }}
                  </span>
                </span>
              </label>
            </fieldset>

            <BaseField v-slot="{ id, describedBy }" :label="t('articles.title')" required>
              <BaseInput :id="id" v-model="titolo" :described-by="describedBy" />
            </BaseField>

            <!-- ── When ── -->
            <div class="grid gap-4 sm:grid-cols-2">
              <BaseField v-slot="{ id, describedBy }" :label="t('calendar.start')" required>
                <BaseDatePicker :id="id" v-model="dataInizio" :described-by="describedBy" />
              </BaseField>
              <BaseField
                v-if="!tuttoIlGiorno"
                v-slot="{ id, describedBy }"
                :label="t('calendar.startTime')"
              >
                <BaseTimePicker :id="id" v-model="oraInizio" :described-by="describedBy" />
              </BaseField>
              <template v-if="conFine">
                <BaseField
                  v-slot="{ id, describedBy }"
                  :label="t('calendar.end')"
                  :info="tuttoIlGiorno ? t('calendar.endExclusive') : undefined"
                >
                  <BaseDatePicker :id="id" v-model="dataFine" :described-by="describedBy" />
                </BaseField>
                <BaseField
                  v-if="!tuttoIlGiorno"
                  v-slot="{ id, describedBy }"
                  :label="t('calendar.endTime')"
                >
                  <BaseTimePicker :id="id" v-model="oraFine" :described-by="describedBy" />
                </BaseField>
              </template>
              <BaseField
                v-if="!tuttoIlGiorno"
                v-slot="{ id, describedBy }"
                :label="t('calendar.timezone')"
                :info="t('calendar.timezoneInfo')"
              >
                <BaseSelect
                  :id="id"
                  v-model="fuso"
                  :options="fusiDisponibili"
                  :described-by="describedBy"
                />
              </BaseField>
            </div>
            <label class="-mt-2 flex items-center gap-2 text-sm">
              <input v-model="conFine" type="checkbox" class="size-5" />
              {{ t('calendar.hasEnd') }}
            </label>
            <div
              v-if="!tuttoIlGiorno && anteprimaInizio"
              class="rounded-xl bg-[var(--sfondo-alt)] p-3 text-sm leading-relaxed"
            >
              <p>
                <strong>{{ t('calendar.inEventZone') }}</strong>
                {{ anteprimaInizio.nelFuso }}
              </p>
              <p v-if="anteprimaInizio.diverso" class="mt-1 text-[var(--testo-tenue)]">
                <strong>{{ t('calendar.onYourClock') }}</strong>
                {{ anteprimaInizio.quiDaTe }}
              </p>
            </div>

            <!-- ── Where and who ── -->
            <BaseField v-slot="{ id, describedBy }" :label="t('calendar.place')">
              <BaseInput :id="id" v-model="luogo" :described-by="describedBy" />
            </BaseField>

            <BaseField v-slot="{ id, describedBy }" :label="t('calendar.description')">
              <BaseTextarea :id="id" v-model="descrizione" :rows="4" :described-by="describedBy" />
            </BaseField>

            <BaseField
              v-slot="{ id, describedBy }"
              :label="t('articles.summary')"
              :info="t('calendar.summaryHint')"
            >
              <BaseInput :id="id" v-model="sommario" :described-by="describedBy" />
            </BaseField>

            <BaseField
              v-slot="{ id, describedBy }"
              :label="t('calendar.participants')"
              :info="t('calendar.participantsHint')"
            >
              <BaseInput
                :id="id"
                v-model="partecipanti"
                placeholder="npub1…"
                :described-by="describedBy"
              />
            </BaseField>

            <BaseField
              v-slot="{ id, describedBy }"
              label="Hashtag"
              :info="t('calendar.hashtagHint')"
            >
              <div class="flex flex-col gap-2">
                <ul v-if="hashtag.length" class="flex flex-wrap gap-2">
                  <li
                    v-for="h in hashtag"
                    :key="h"
                    class="superficie flex items-center gap-2 rounded-full border px-3 py-1 text-sm"
                  >
                    <span>{{ h }}</span>
                    <button
                      type="button"
                      class="text-xs underline"
                      :aria-label="t('calendar.removeTag', { tag: h })"
                      @click="togliHashtag(h)"
                    >
                      ×
                    </button>
                  </li>
                </ul>
                <div class="flex flex-wrap items-center gap-2">
                  <div class="min-w-48 flex-1">
                    <BaseInput
                      :id="id"
                      v-model="nuovoHashtag"
                      :described-by="describedBy"
                      placeholder="live"
                      @keydown.enter.prevent="aggiungiHashtag"
                    />
                  </div>
                  <BaseButton size="sm" :disabled="!nuovoHashtag.trim()" @click="aggiungiHashtag">
                    {{ t('calendar.add') }}
                  </BaseButton>
                </div>
              </div>
            </BaseField>

            <EventTagAggiuntivi
              v-model="tagExtra"
              :nomi-del-form="nomiDelForm"
              :da-evento-esistente="modifica"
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
              @restart="nuovo"
            />
          </form>
        </BaseCard>

        <ClientOnly>
          <BaseCard v-if="bozza.invio.esito.value" :title="t('compose.result')">
            <PublishResult :esito="bozza.invio.esito.value" />
            <BaseAlert v-if="bozza.invio.esito.value.riuscita" tono="info" class="mt-3">
              <NuxtLink to="/calendar-events" class="underline">
                {{ t('calendar.goToCalendar') }}
              </NuxtLink>
              · {{ t('calendar.mayTakeAMoment') }}
            </BaseAlert>
          </BaseCard>
        </ClientOnly>
      </div>

      <div class="flex min-w-0 flex-col gap-6">
        <!--
          The image is uploaded from here: whoever has the poster on disk
          should not have to interrupt composing the event, go to Media, upload
          it, copy the address and come back.
        -->
        <BaseCard>
          <MediaCampoImmagine
            v-model="immagine"
            :label="t('calendar.image')"
            :hint="t('calendar.imageHint')"
            proporzione="1"
            misura="1200 × 1200"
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
.opt {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 14px;
  border: 1px solid var(--bordo);
  border-radius: 16px;
  background: var(--superficie);
  cursor: pointer;
}
.opt.on {
  border-color: var(--accento-forte);
  background: var(--accento-tenue);
}
</style>
