<script setup lang="ts">
import { getKindDefinition } from '@nmc/nostr-core'

import { useProfiloProprio } from '~/stores/profiloProprio'

/**
 * The profile (kind 0): the person, not the podcast — the show's card has its
 * own section. Loaded from the relays first, because publishing replaces the
 * whole profile: a field missing here would disappear.
 */
const { t } = useI18n()
useHead({ title: () => `${t('nav.profile')} · ${t('brand')}` })

const identita = useIdentity()
const bozza = useEventDraft()
const esistente = useEventoEsistente()
const profiloProprio = useProfiloProprio()

const nome = ref('')
const nomeVisualizzato = ref('')
const descrizione = ref('')
const immagine = ref('')
const copertina = ref('')
const sito = ref('')
const nip05 = ref('')
const lud16 = ref('')
const bot = ref(false)

/** True when we started from an already published profile. */
const daPubblicato = ref(false)

/*
 * What in the published profile has no field here.
 *
 * Kind 0 is free-form JSON and the clients write what they like in it —
 * `pronouns`, `birthday`, extensions of their own. The profile is replaceable:
 * saving it from this page rewrites everything, and without setting those
 * fields aside they would vanish on the first save. They are not shown
 * editable because a value can be an object, not a line of text: they are
 * listed and republished as they were.
 */
const campiEstranei = ref<Record<string, unknown>>({})
const nomiCampiEstranei = computed(() => Object.keys(campiEstranei.value))

/** The profile's tags: kind 0 writes none, so everything that was there stays. */
const nomiDelFormProfilo = ['client']
const conservatiProfilo = useTagConservati(nomiDelFormProfilo)
const tagExtraProfilo = conservatiProfilo.tags

/**
 * The profile is **replaceable**: there is a single version per pubkey, and
 * republishing it replaces the previous one entirely.
 *
 * Hence the consequence that makes loading first compulsory: a field left
 * empty does not stay as it was, it **disappears**. Publishing a profile
 * composed from scratch would delete everything already there.
 */
async function carica(): Promise<void> {
  const trovato = await esistente.perCoordinata(0)
  if (!trovato) return

  const definizione = getKindDefinition(0)
  if (!definizione) return

  try {
    const dati = definizione.parse(trovato)
    nome.value = dati.name ?? ''
    nomeVisualizzato.value = dati.display_name ?? ''
    descrizione.value = dati.about ?? ''
    immagine.value = dati.picture ?? ''
    copertina.value = dati.banner ?? ''
    sito.value = dati.website ?? ''
    nip05.value = dati.nip05 ?? ''
    lud16.value = dati.lud16 ?? ''
    bot.value = dati.bot === true
    // Everything that has no field on this page: it is kept and rewritten
    // identical, without trying to interpret it.
    const noti = new Set([
      'name',
      'display_name',
      'about',
      'picture',
      'banner',
      'website',
      'nip05',
      'lud16',
      'lud06',
      'bot',
    ])
    campiEstranei.value = Object.fromEntries(
      Object.entries(dati as Record<string, unknown>).filter(([k]) => !noti.has(k)),
    )
    conservatiProfilo.fotografa(definizione, trovato, dati)
    daPubblicato.value = true
  } catch (e) {
    esistente.errore.value = t('profile.unreadable', {
      why: e instanceof Error ? e.message : String(e),
    })
  }
}

onMounted(() => {
  if (identita.pubkey) void carica()
})
// Another identity, another profile: the switch between saved identities
// lands here too, not only a fresh login.
watch(
  () => identita.pubkey,
  (pubkey) => {
    if (!pubkey) return
    void carica()
  },
)

// Once published, the menu shows the new name at once, not at the next reload.
watch(
  () => bozza.pubblicato.value,
  (pubblicato) => {
    const firmato = bozza.firmato.value
    if (pubblicato && firmato) profiloProprio.usa(firmato.pubkey, firmato)
  },
)

/** The profile these fields make; the empty ones are not written. */
const input = computed(() => ({
  // Other people's fields first: the ones below take precedence should a
  // client happen to have used the same name with a different value.
  ...campiEstranei.value,
  name: nome.value.trim() || undefined,
  display_name: nomeVisualizzato.value.trim() || undefined,
  about: descrizione.value.trim() || undefined,
  picture: immagine.value.trim() || undefined,
  banner: copertina.value.trim() || undefined,
  website: sito.value.trim() || undefined,
  nip05: nip05.value.trim() || undefined,
  lud16: lud16.value.trim() || undefined,
  bot: bot.value || undefined,
}))

/** The event as it would go out now, for the preview under the form. */
const anteprima = computed(() =>
  bozza.prova(getKindDefinition(0), input.value, { aggiuntivi: tagExtraProfilo.value }),
)

function componi(): boolean {
  const definizione = getKindDefinition(0)
  if (!definizione) {
    bozza.errore.value = 'Kind 0?'
    return false
  }
  // The empty fields are not written: the definition discards them, and a
  // field present but empty would be read as "set to nothing".
  return bozza.costruisci(definizione, input.value, { aggiuntivi: tagExtraProfilo.value })
}

/** Laid out as in the mockup: names side by side, then the addresses in a row. */
const campiNome = [
  { modello: 'nomeVisualizzato', chiave: 'displayName' },
  { modello: 'nome', chiave: 'name' },
] as const
const campiIndirizzi = [
  { modello: 'sito', chiave: 'website' },
  { modello: 'nip05', chiave: 'nip05' },
  { modello: 'lud16', chiave: 'lud16' },
] as const

const valori = { nome, nomeVisualizzato, sito, nip05, lud16 }
</script>

<template>
  <div class="flex flex-col gap-6">
    <div>
      <h1 class="text-3xl font-bold tracking-tight">{{ t('nav.profile') }}</h1>
      <p class="mt-1 text-[var(--testo-tenue)]">{{ t('profile.lead') }}</p>
    </div>

    <ClientOnly>
      <SenzaIdentita v-if="!identita.autenticato" :cosa="t('profile.what')" />

      <template v-else>
        <div
          v-if="esistente.caricamento.value"
          class="superficie h-16 animate-pulse rounded-xl border"
        />
        <BaseAlert v-if="esistente.errore.value" tono="avviso">
          {{ esistente.errore.value }}
        </BaseAlert>
        <BaseAlert v-if="!esistente.caricamento.value && !daPubblicato" tono="avviso">
          {{ t('profile.nothingLoaded') }}
        </BaseAlert>

        <div class="split">
          <div class="flex min-w-0 flex-col gap-6">
            <BaseCard>
              <form class="flex flex-col gap-4" @submit.prevent>
                <div class="grid gap-4 sm:grid-cols-2">
                  <BaseField
                    v-for="c in campiNome"
                    :key="c.modello"
                    v-slot="{ id, describedBy }"
                    :label="t(`profile.fields.${c.chiave}`)"
                    :info="t(`profile.fields.${c.chiave}Info`)"
                  >
                    <BaseInput
                      :id="id"
                      v-model="valori[c.modello].value"
                      :described-by="describedBy"
                    />
                  </BaseField>
                </div>

                <BaseField v-slot="{ id, describedBy }" :label="t('profile.fields.about')">
                  <BaseTextarea
                    :id="id"
                    v-model="descrizione"
                    :rows="4"
                    :described-by="describedBy"
                  />
                </BaseField>

                <div class="grid gap-4 sm:grid-cols-3">
                  <BaseField
                    v-for="c in campiIndirizzi"
                    :key="c.modello"
                    v-slot="{ id, describedBy }"
                    :label="t(`profile.fields.${c.chiave}`)"
                    :info="t(`profile.fields.${c.chiave}Info`)"
                  >
                    <BaseInput
                      :id="id"
                      v-model="valori[c.modello].value"
                      :described-by="describedBy"
                    />
                  </BaseField>
                </div>

                <label class="flex items-center gap-2">
                  <input v-model="bot" type="checkbox" />
                  {{ t('profile.bot') }}
                </label>

                <p class="text-sm text-[var(--testo-tenue)]">
                  {{
                    nomiCampiEstranei.length
                      ? t('profile.otherFields', { list: nomiCampiEstranei.join(', ') })
                      : t('profile.otherFieldsKept')
                  }}
                </p>

                <EventTagAggiuntivi
                  v-model="tagExtraProfilo"
                  :nomi-del-form="nomiDelFormProfilo"
                  :da-evento-esistente="daPubblicato"
                />

                <ClientOnly>
                  <EventPreview
                    :template="bozza.firmato.value ? bozza.template.value : anteprima"
                    :firmato="bozza.firmato.value"
                    chiuso
                  />
                </ClientOnly>

                <PublishBar :bozza="bozza" :componi="componi" @restart="bozza.azzera()">
                  <BaseButton
                    variant="fantasma"
                    :loading="esistente.caricamento.value"
                    @click="carica"
                  >
                    {{ t('profile.reload') }}
                  </BaseButton>
                </PublishBar>
              </form>
            </BaseCard>
            <BaseCard v-if="bozza.invio.esito.value" :title="t('compose.result')">
              <PublishResult :esito="bozza.invio.esito.value" />
            </BaseCard>
          </div>

          <div class="flex flex-col gap-6">
            <BaseCard>
              <MediaCampoImmagine
                v-model="immagine"
                :label="t('profile.fields.picture')"
                :hint="t('profile.fields.pictureHint')"
                proporzione="1"
                misura="400 × 400"
              />
            </BaseCard>
            <BaseCard>
              <MediaCampoImmagine
                v-model="copertina"
                label="Banner"
                :hint="t('profile.fields.bannerHint')"
                proporzione="3/1"
                misura="1500 × 500"
              />
            </BaseCard>
            <BaseCard :title="t('profile.podcast.title')">
              <p class="text-sm">{{ t('profile.podcast.text') }}</p>
              <BaseButton size="sm" class="mt-3" to="/podcast/show">
                {{ t('nav.podcast') }}
              </BaseButton>
            </BaseCard>
          </div>
        </div>
      </template>
    </ClientOnly>
  </div>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
@media (max-width: 1100px) {
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
