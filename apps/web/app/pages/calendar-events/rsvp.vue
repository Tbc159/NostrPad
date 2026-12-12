<script setup lang="ts">
import { getKindDefinition, newCalendarIdentifier } from '@nmc/nostr-core'

const bozza = useEventDraft()
const esistente = useEventoEsistente()
const rotta = useRoute()

/** True when an answer already given is being changed. */
const modifica = ref(false)

const { t } = useI18n()
useHead({
  title: () => `${modifica.value ? t('rsvp.change') : t('rsvp.answer')} · ${t('brand')}`,
})

const identificatore = ref(newCalendarIdentifier())
/** The coordinate of the event being answered: `<kind>:<pubkey>:<d>`. */
const coordinata = ref('')
const stato = ref<'accepted' | 'declined' | 'tentative'>('accepted')
const disponibilita = ref<'busy' | 'free'>('busy')
const nota = ref('')

const risposte = computed(() => [
  { id: 'accepted' as const, testo: t('rsvp.accepted') },
  { id: 'tentative' as const, testo: t('rsvp.tentative') },
  { id: 'declined' as const, testo: t('rsvp.declined') },
])

const coordinataValida = computed(() => /^\d+:[0-9a-f]{64}:.*$/i.test(coordinata.value.trim()))

/** The answer's tags that this form does not write, kept to the letter. */
const nomiDelForm = ['d', 'a', 'e', 'status', 'fb', 'p', 'client']
const conservati = useTagConservati(nomiDelForm)
const tagExtra = conservati.tags

onMounted(async () => {
  const d = rotta.query.d
  const a = rotta.query.a
  // Arriving from a calendar event we receive the coordinate to answer.
  if (typeof a === 'string' && a) coordinata.value = a
  if (typeof d === 'string' && d) await riapri(d)
})

async function riapri(d: string): Promise<void> {
  const trovato = await esistente.perCoordinata(31925, d)
  if (!trovato) return

  const definizione = getKindDefinition(31925)
  if (!definizione) return

  try {
    const dati = definizione.parse(trovato)
    modifica.value = true
    // The identifier stays as it was: it is what makes this a replacement of
    // the previous answer instead of a second answer to the same event, which
    // would leave the organiser with two contradictory RSVPs.
    identificatore.value = dati.identifier
    coordinata.value = dati.eventAddress
    stato.value = dati.status
    disponibilita.value = dati.freebusy ?? 'busy'
    nota.value = dati.note
    conservati.fotografa(definizione, trovato, {
      identifier: dati.identifier,
      eventAddress: dati.eventAddress,
      status: dati.status,
      ...(dati.freebusy ? { freebusy: dati.freebusy } : {}),
      ...(dati.note ? { note: dati.note } : {}),
    })
  } catch (e) {
    esistente.errore.value = t('rsvp.unreadable', {
      reason: e instanceof Error ? e.message : String(e),
    })
  }
}

/** The answer these fields make, as the kind's definition takes it. */
const input = computed(() => ({
  identifier: identificatore.value,
  eventAddress: coordinata.value.trim(),
  status: stato.value,
  // Availability on a refusal makes no sense and the definition discards
  // it: it is not even sent.
  ...(stato.value === 'declined' ? {} : { freebusy: disponibilita.value }),
  ...(nota.value.trim() ? { note: nota.value.trim() } : {}),
  // The organiser is to be notified: it is the pubkey inside the coordinate.
  ...(coordinataValida.value ? { organizer: coordinata.value.split(':')[1] } : {}),
}))

/** The event as it would go out now, for the preview under the form. */
const anteprima = computed(() =>
  coordinataValida.value
    ? bozza.prova(getKindDefinition(31925), input.value, { aggiuntivi: tagExtra.value })
    : null,
)

function componi(): boolean {
  const definizione = getKindDefinition(31925)
  if (!definizione) {
    bozza.errore.value = t('calendar.noKind', { kind: 31925 })
    return false
  }
  return bozza.costruisci(definizione, input.value, { aggiuntivi: tagExtra.value })
}

/** After an answer: the form empty, for another invitation. */
function nuovo(): void {
  coordinata.value = ''
  nota.value = ''
  bozza.azzera()
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-3xl font-bold tracking-tight">
          {{ modifica ? t('rsvp.change') : t('rsvp.answer') }}
        </h1>
        <p class="mt-1 text-[var(--testo-tenue)]">{{ t('rsvp.lead') }}</p>
      </div>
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
        {{ t('rsvp.replaces') }}
      </BaseAlert>
    </ClientOnly>

    <BaseCard>
      <form class="flex flex-col gap-4" @submit.prevent>
        <BaseField
          v-slot="{ id, describedBy }"
          :label="t('rsvp.event')"
          required
          :info="t('rsvp.eventInfo')"
        >
          <BaseInput
            :id="id"
            v-model="coordinata"
            placeholder="31923:…:riunione"
            :described-by="describedBy"
          />
        </BaseField>

        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-sm font-semibold">{{ t('rsvp.yourAnswer') }}</legend>
          <div class="grid gap-3 sm:grid-cols-3">
            <label
              v-for="r in risposte"
              :key="r.id"
              class="flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5"
              :class="
                stato === r.id
                  ? 'border-[var(--accento-forte)] bg-[var(--accento-tenue)]'
                  : 'border-[var(--bordo)] bg-[var(--superficie)]'
              "
            >
              <input v-model="stato" type="radio" :value="r.id" />
              <strong>{{ r.testo }}</strong>
            </label>
          </div>
        </fieldset>

        <fieldset v-if="stato !== 'declined'" class="flex flex-col gap-2">
          <legend class="mb-1 text-sm font-semibold">{{ t('rsvp.availability') }}</legend>
          <div class="flex gap-4 text-sm">
            <label class="flex items-center gap-2">
              <input v-model="disponibilita" type="radio" value="busy" />
              {{ t('rsvp.busy') }}
            </label>
            <label class="flex items-center gap-2">
              <input v-model="disponibilita" type="radio" value="free" />
              {{ t('rsvp.free') }}
            </label>
          </div>
        </fieldset>

        <BaseField v-slot="{ id, describedBy }" :label="t('rsvp.note')">
          <BaseTextarea :id="id" v-model="nota" :rows="2" :described-by="describedBy" />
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
          :disabled="!coordinataValida"
          @restart="nuovo"
        />
      </form>
    </BaseCard>

    <ClientOnly>
      <BaseCard v-if="bozza.invio.esito.value" :title="t('compose.result')">
        <PublishResult :esito="bozza.invio.esito.value" />
      </BaseCard>
    </ClientOnly>
  </div>
</template>
