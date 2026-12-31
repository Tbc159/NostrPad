<script setup lang="ts">
import {
  audioAdattoAlPodcast,
  fileSuBlossom,
  modificaEpisodio,
  podcastEpisodeDefinition,
  type AudioEpisodio,
  type NostrEvent,
} from '@nmc/nostr-core'

/**
 * One published episode: its fields and its files, to be changed.
 *
 * A kind 54 cannot be edited, so saving publishes it again with the same GUID:
 * for the apps it stays the same episode (see `modificaEpisodio`). Everything
 * is saved together, the new audio file included: one version, one signature,
 * instead of one per field.
 */
const props = defineProps<{ guid: string }>()

const { t } = useI18n()
const identita = useIdentity()
const blossom = useBlossom()
const episodi = useEpisodi()

/** The version the form was filled from. */
const base = shallowRef<NostrEvent | null>(null)
const modulo = ref<ModuloEpisodio | null>(null)

interface NuovoAudio {
  file: File
  mime: string
  durata?: number
  anteprima: string
  /** Once on Blossom: a save retried after a failed signature does not upload again. */
  caricato?: { url: string; size: number }
}
const nuovoAudio = shallowRef<NuovoAudio | null>(null)

const attuale = computed(() => episodi.trova(props.guid))
const letto = computed(() => (base.value ? podcastEpisodeDefinition.parse(base.value) : null))
const audio = computed(() => letto.value?.audio[0] ?? null)

const suBlossom = computed(
  () => !!audio.value && fileSuBlossom(audio.value.url, blossom.server.value),
)

const modifiche = computed(() =>
  base.value && modulo.value ? modificheDalModulo(base.value, modulo.value) : {},
)
const daSalvare = computed(() => Object.keys(modifiche.value).length > 0 || !!nuovoAudio.value)
/** Someone published a newer version while the form was being filled. */
const superata = computed(
  () => !!base.value && !!attuale.value && attuale.value.id !== base.value.id,
)

function scartaAudio(): void {
  if (nuovoAudio.value) URL.revokeObjectURL(nuovoAudio.value.anteprima)
  nuovoAudio.value = null
}
function annullaAudio(): void {
  scartaAudio()
  if (modulo.value) modulo.value.nomeFile = audio.value?.name ?? ''
}
function apri(evento: NostrEvent): void {
  scartaAudio()
  base.value = evento
  modulo.value = moduloDaEpisodio(evento)
}
// The relays may bring a newer version than the one opened: taken at once if
// nothing was touched, otherwise the page says so and leaves the choice.
watch(
  attuale,
  (e) => {
    if (e && (!base.value || !daSalvare.value)) apri(e)
  },
  { immediate: true },
)
onBeforeUnmount(scartaAudio)

const inCorso = ref(false)
const fase = ref<string | null>(null)
const errore = ref<string | null>(null)
const salvato = ref<{ avviso: string | null } | null>(null)
watch(daSalvare, (si) => {
  if (si) salvato.value = null
})

async function scegliAudio(evento: Event): Promise<void> {
  const input = evento.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !modulo.value) return
  errore.value = null
  // The only check that it is the same episode: about the same length.
  const prova = await stessoEpisodio(file, letto.value?.duration, (f, e) =>
    t('episodes.sameEpisode', { file: f, episode: e }),
  )
  if (!prova.ok) return
  scartaAudio()
  nuovoAudio.value = {
    file,
    mime: file.type || 'audio/mpeg',
    ...(prova.durata ? { durata: prova.durata } : {}),
    anteprima: URL.createObjectURL(file),
  }
  modulo.value.nomeFile = file.name
}

async function caricaAudio(nuovo: NuovoAudio): Promise<{ url: string; size: number }> {
  if (blossom.motivoNonCaricabile.value) throw new Error(blossom.motivoNonCaricabile.value)
  const prima = await blossom.chiedi(nuovo.file.size, nuovo.mime)
  if (prima.esito === 'rifiutato') throw new Error(prima.motivo)
  fase.value = t('episodes.uploading', { name: nuovo.file.name })
  const { descrittore } = await blossom.carica(nuovo.file, {
    mime: nuovo.mime,
    nome: nuovo.file.name,
  })
  return { url: descrittore.url, size: descrittore.size ?? nuovo.file.size }
}

async function salva(): Promise<void> {
  if (!base.value || !modulo.value || superata.value) return
  if (!identita.puoFirmare) {
    errore.value = identita.motivoNonFirmabile ?? t('episodes.needSigner')
    return
  }
  inCorso.value = true
  errore.value = null
  try {
    const cambi = { ...modifiche.value }
    const nuovo = nuovoAudio.value
    if (nuovo) {
      nuovo.caricato ??= await caricaAudio(nuovo)
      const nome = modulo.value.nomeFile.trim()
      const sorgente: AudioEpisodio = {
        ...nuovo.caricato,
        mime: nuovo.mime,
        ...(nome ? { name: nome } : {}),
      }
      // Other sources were the old recording in another format: they go too.
      cambi.audio = [sorgente]
      if (nuovo.durata) cambi.duration = nuovo.durata
    }
    const titolo = modulo.value.titolo.trim()
    const template = modificaEpisodio(base.value, cambi, Math.floor(Date.now() / 1000))
    const { firmato, avviso } = await episodi.ripubblica(template, (quale) => {
      fase.value = t(quale === 'firma' ? 'episodes.signing' : 'episodes.publishing', {
        title: titolo,
      })
    })
    apri(firmato)
    await nextTick()
    salvato.value = { avviso }
  } catch (e) {
    errore.value = e instanceof Error ? e.message : String(e)
  } finally {
    inCorso.value = false
    fase.value = null
  }
}

const completo = computed(
  () => !!modulo.value?.titolo.trim() && !!modulo.value.descrizione.trim() && !!letto.value,
)
const tipi = computed(() => [
  { value: '', label: t('uploader.episode.full') },
  { value: 'trailer', label: 'Trailer' },
  { value: 'bonus', label: 'Bonus' },
])
const host = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
const peso = (byte: number): string => `${(byte / 1024 / 1024).toFixed(1)} MB`
</script>

<template>
  <SenzaIdentita v-if="!identita.pubkey" :cosa="t('podcast.tabs.episodes')" />
  <p v-else-if="!modulo && !episodi.ultimaLettura.value" class="text-sm">
    {{ t('episodes.loading') }}
  </p>
  <BaseAlert v-else-if="!modulo || !letto" tono="avviso">{{ t('episodes.notFound') }}</BaseAlert>

  <form v-else class="flex flex-col gap-6" @submit.prevent="salva">
    <BaseAlert v-if="superata && attuale" tono="avviso">
      {{ t('episodes.newer') }}
      <BaseButton size="sm" class="mt-2" @click="apri(attuale)">
        {{ t('episodes.reload') }}
      </BaseButton>
    </BaseAlert>

    <BaseCard :title="t('episodes.cardTitle')">
      <div class="flex flex-col gap-4">
        <BaseField v-slot="{ id }" :label="t('uploader.title')" required>
          <BaseInput :id="id" v-model="modulo.titolo" :disabled="inCorso" />
        </BaseField>
        <BaseField
          v-slot="{ id }"
          :label="t('uploader.description')"
          :info="t('uploader.episode.descriptionInfo')"
          required
        >
          <BaseTextarea :id="id" v-model="modulo.descrizione" :rows="4" />
        </BaseField>
        <BaseField
          v-slot="{ id }"
          :label="t('uploader.episode.notes')"
          :info="t('uploader.episode.notesInfo')"
        >
          <BaseTextarea :id="id" v-model="modulo.note" :rows="6" />
        </BaseField>
        <div class="grid gap-3 sm:grid-cols-3">
          <BaseField v-slot="{ id }" :label="t('uploader.episode.number')">
            <BaseInput :id="id" v-model="modulo.numero" type="number" />
          </BaseField>
          <BaseField v-slot="{ id }" :label="t('uploader.episode.season')">
            <BaseInput :id="id" v-model="modulo.stagione" type="number" />
          </BaseField>
          <BaseField v-slot="{ id }" :label="t('uploader.episode.type')">
            <BaseSelect :id="id" v-model="modulo.tipo" :options="tipi" />
          </BaseField>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <BaseField
            v-slot="{ id }"
            :label="t('uploader.episode.firstPublished')"
            :info="t('episodes.dateInfo')"
          >
            <BaseDatePicker :id="id" v-model="modulo.giorno" />
          </BaseField>
          <BaseField v-if="modulo.giorno" v-slot="{ id }" :label="t('uploader.episode.time')">
            <BaseTimePicker :id="id" v-model="modulo.ora" />
          </BaseField>
        </div>
        <div class="flex flex-col gap-2">
          <label class="flex items-center gap-2">
            <input v-model="modulo.esplicito" type="checkbox" />
            {{ t('uploader.sensitive') }}
          </label>
          <BaseInput
            v-if="modulo.esplicito"
            v-model="modulo.motivo"
            :placeholder="t('uploader.sensitiveReason')"
          />
        </div>
      </div>
    </BaseCard>

    <BaseCard :title="t('episodes.audioTitle')">
      <div class="flex flex-col gap-4">
        <audio
          v-if="nuovoAudio || audio"
          :key="nuovoAudio?.anteprima ?? audio?.url"
          :src="nuovoAudio?.anteprima ?? audio?.url"
          controls
          preload="none"
          class="w-full"
        />
        <p v-if="nuovoAudio" class="text-sm" aria-live="polite">
          {{
            [
              t('episodes.audioChosen', { name: nuovoAudio.file.name }),
              peso(nuovoAudio.file.size),
              nuovoAudio.durata ? formatoDurata(nuovoAudio.durata) : '',
            ]
              .filter(Boolean)
              .join(' · ')
          }}
        </p>
        <p v-else-if="audio" class="text-sm text-[var(--testo-tenue)]">
          {{
            [
              t(suBlossom ? 'episodes.audioOn' : 'episodes.stillOn', {
                host: host(audio.url),
                hosts: host(audio.url),
              }),
              audio.size ? peso(audio.size) : '',
              letto.duration ? formatoDurata(letto.duration) : '',
            ]
              .filter(Boolean)
              .join(' · ')
          }}
          <br />
          <a
            :href="audio.url"
            target="_blank"
            rel="noopener noreferrer"
            class="break-all text-[var(--link)] underline"
          >
            {{ audio.url }}
          </a>
        </p>
        <BaseAlert v-if="nuovoAudio && !audioAdattoAlPodcast(nuovoAudio.mime)" tono="avviso">
          {{ t('uploader.notMp3', { files: nuovoAudio.file.name, types: nuovoAudio.mime }) }}
        </BaseAlert>
        <div class="flex flex-wrap gap-2">
          <label class="filebtn" :class="inCorso && 'pointer-events-none opacity-60'">
            {{ t('episodes.replaceAudio') }}
            <input
              type="file"
              accept="audio/*"
              class="sr-only"
              :disabled="inCorso"
              @change="scegliAudio"
            />
          </label>
          <BaseButton
            v-if="nuovoAudio"
            variant="fantasma"
            :disabled="inCorso"
            @click="annullaAudio"
          >
            {{ t('episodes.keepAudio') }}
          </BaseButton>
        </div>
        <BaseField
          v-slot="{ id, describedBy }"
          :label="t('episodes.fileName')"
          :hint="t('episodes.fileNameHint')"
        >
          <BaseInput
            :id="id"
            v-model="modulo.nomeFile"
            :described-by="describedBy"
            :disabled="inCorso || (!nuovoAudio && !audio?.mime)"
            :placeholder="audio ? nomeDallIndirizzo(audio.url) : ''"
          />
        </BaseField>
      </div>
    </BaseCard>

    <BaseCard>
      <MediaCopertinaQuadrata
        v-model="modulo.immagine"
        :label="t('uploader.episode.image')"
        :hint="t('uploader.episode.imageHint')"
      />
    </BaseCard>

    <div class="flex flex-col gap-3">
      <p class="text-sm text-[var(--testo-tenue)]">{{ t('episodes.saveInfo') }}</p>
      <p v-if="fase" class="text-sm" aria-live="polite">{{ fase }}</p>
      <BaseAlert v-if="errore" tono="pericolo">{{ errore }}</BaseAlert>
      <BaseAlert v-if="salvato" :tono="salvato.avviso ? 'info' : 'successo'">
        {{ t('episodes.saved') }} {{ salvato.avviso }}
      </BaseAlert>
      <div class="flex flex-wrap gap-2">
        <BaseButton
          type="submit"
          variant="primario"
          :loading="inCorso"
          :disabled="inCorso || !daSalvare || !completo || superata || !identita.puoFirmare"
        >
          {{ t('episodes.save') }}
        </BaseButton>
        <BaseButton
          v-if="daSalvare && base"
          variant="fantasma"
          :disabled="inCorso"
          @click="apri(attuale ?? base)"
        >
          {{ t('episodes.discard') }}
        </BaseButton>
      </div>
      <p v-if="!identita.puoFirmare" class="text-sm text-[var(--testo-tenue)]">
        {{ identita.motivoNonFirmabile ?? t('episodes.needSigner') }}
      </p>
    </div>

    <BaseCard v-if="salvato" :title="t('episodes.updateFeed.title')">
      <p>{{ t('episodes.updateFeed.text') }}</p>
      <div class="mt-3 flex flex-wrap gap-2">
        <BaseButton variant="primario" to="/podcast/feed?prepare=1">
          {{ t('episodes.updateFeed.go') }}
        </BaseButton>
        <BaseButton to="/podcast/episodes">{{ t('episodes.updateFeed.later') }}</BaseButton>
      </div>
    </BaseCard>
  </form>
</template>

<style scoped>
.filebtn {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid var(--bordo);
  border-radius: 999px;
  font-weight: 600;
  cursor: pointer;
}
.filebtn:focus-within {
  outline: 2px solid var(--accento-forte);
  outline-offset: 2px;
}
</style>
