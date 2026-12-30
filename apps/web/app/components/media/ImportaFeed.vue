<script setup lang="ts">
import type { EpisodioImportato } from '@nmc/nostr-core'

import { chiaveEpisodio, type FileMancanti } from '~/composables/useImportPodcast'

/**
 * Importing a podcast from another host: the page side of `useImportPodcast`.
 *
 * In the order that loses nothing: read the old feed, choose the key, check
 * the show, publish the card, publish the episodes. Files are copied to
 * Blossom; one that cannot be copied stays at its old address and is
 * replaced later from Episodes. Everything the import will not carry is shown
 * before the first signature.
 */

const { t } = useI18n()
const imp = useImportPodcast()
const identita = useIdentity()

/** The active account as the user knows it: its profile name, or the start of its npub. */
const xmlIncollato = ref('')
const mostraIncolla = ref(false)

async function daFile(ev: Event): Promise<void> {
  const file = (ev.target as HTMLInputElement).files?.[0]
  if (!file) return
  await imp.leggiTesto(await file.text(), imp.urlFonte.value || undefined)
}

// The card on this key is looked at as soon as there is something to import.
watch(
  () => imp.aperto.value,
  (aperto) => {
    if (aperto) void imp.controllaScheda()
  },
)

const peso = (byte: number): string =>
  byte >= 1024 ** 3
    ? `${(byte / 1024 ** 3).toFixed(1)} GB`
    : `${Math.max(1, Math.round(byte / 1024 ** 2))} MB`

const data = (secondi?: number): string =>
  secondi
    ? new Date(secondi * 1000).toLocaleDateString(linguaDate(), { dateStyle: 'medium' })
    : t('import.noDate')

const durata = (secondi?: number): string => {
  if (!secondi) return ''
  const h = Math.floor(secondi / 3600)
  const m = Math.floor((secondi % 3600) / 60)
  const s = String(secondi % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** A copy of the set with the value added or removed: a new Set, so Vue sees the change. */
function alternato<T>(insieme: ReadonlySet<T>, valore: T): Set<T> {
  const copia = new Set(insieme)
  if (copia.has(valore)) copia.delete(valore)
  else copia.add(valore)
  return copia
}

const toggleLotto = (k: string): void => {
  imp.lotto.value = alternato(imp.lotto.value, k)
}
const toggleDestinatario = (i: number): void => {
  imp.destinatariEsclusi.value = alternato(imp.destinatariEsclusi.value, i)
}

const tipi = computed(() => [
  { value: 'episodic', label: t('feedDetails.episodic') },
  { value: 'serial', label: t('feedDetails.serial') },
])

/*
 * A feed of Spotify for Creators is on Spotify by construction, and its <link>
 * — the show's page there — already goes into the card as a website, where the
 * Distribution tab recognises it. So Spotify is not asked about.
 */
const spotifyNoto = computed(
  () => imp.aperto.value?.podcast.ospitatoDa === 'spotify' && !!imp.aperto.value.podcast.sito,
)
const piattaformeDaChiedere = computed(() =>
  [
    { id: 'apple', nome: 'Apple Podcasts' },
    { id: 'spotify', nome: 'Spotify' },
    { id: 'amazon', nome: 'Amazon Music' },
    { id: 'youtube', nome: 'YouTube' },
  ].filter((p) => !(p.id === 'spotify' && spotifyNoto.value)),
)

/** The card is published, or the one on the key already carries this show's identity. */
const schedaPronta = computed(
  () =>
    imp.scheda.pubblicato.value ||
    (!!imp.datiEsistenti.value?.podcastGuid &&
      imp.datiEsistenti.value.podcastGuid === imp.aperto.value?.podcast.podcastGuid),
)

const categoria = computed(() => {
  const c = imp.campi.categoria
  return c ? [c.principale, c.sotto].filter(Boolean).join(' / ') : ''
})

/** Where a tag that will not be carried is used: «in the show and in 2 episodes». */
const doveUsato = (n: { nelCanale: boolean; episodi: number }): string =>
  [
    n.nelCanale ? t('import.where.show') : '',
    n.episodi ? t('import.where.episodes', { n: n.episodi }) : '',
  ]
    .filter(Boolean)
    .join(' · ')

const etichettaStato = (stato: string): string => t(`import.state.${stato}`)

/** A core warning in the interface's language: by its code, with its values. */
const avviso = (a: {
  codice: string
  testo: string
  episodio?: string
  dati?: Record<string, string | number>
}): string => t(`import.warnings.${a.codice}`, { ...(a.dati ?? {}), episode: a.episodio ?? '' })

/** What a waiting episode still needs, or `null` when it is not waiting. */
function attesa(e: EpisodioImportato): FileMancanti | null {
  const a = imp.avanzamento.value[chiaveEpisodio(e)]
  return a?.stato === 'in-attesa-file' ? (a.mancanti ?? {}) : null
}

async function allegaFile(
  e: EpisodioImportato,
  tipo: 'audio' | 'immagine',
  evento: Event,
): Promise<void> {
  const input = evento.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (
    tipo === 'audio' &&
    !(
      await stessoEpisodio(file, e.durata, (f, d) =>
        t('episodes.sameEpisode', { file: f, episode: d }),
      )
    ).ok
  )
    return
  await imp.allega(e, tipo, file)
}

// The files left at the old host can be put on Blossom later, by hand.
const restatiAllOriginale = computed(() => imp.restatiOriginali.value.size > 0)
</script>

<template>
  <div class="flex flex-col gap-6">
    <!-- ── 1. The old feed ── -->
    <BaseCard :title="t('import.read.title')" :subtitle="t('import.read.subtitle')">
      <form class="flex flex-col gap-3" @submit.prevent="imp.leggiUrl(imp.urlFonte.value)">
        <BaseField
          v-slot="{ id, describedBy }"
          :label="t('import.read.url')"
          :info="t('import.read.urlInfo')"
        >
          <BaseInput
            :id="id"
            v-model="imp.urlFonte.value"
            :described-by="describedBy"
            placeholder="https://anchor.fm/s/…/podcast/rss"
          />
        </BaseField>
        <div class="flex flex-wrap items-center gap-2">
          <BaseButton
            type="submit"
            variant="primario"
            :loading="imp.inLettura.value"
            :disabled="!imp.urlFonte.value.trim()"
          >
            {{ t('import.read.go') }}
          </BaseButton>
          <BaseButton variant="fantasma" @click="mostraIncolla = !mostraIncolla">
            {{ t('import.read.paste') }}
          </BaseButton>
        </div>
      </form>

      <div v-if="mostraIncolla" class="mt-4 flex flex-col gap-3">
        <BaseField v-slot="{ id }" :label="t('import.read.xml')">
          <BaseTextarea :id="id" v-model="xmlIncollato" :rows="5" />
        </BaseField>
        <div class="flex flex-wrap items-center gap-3">
          <BaseButton
            :disabled="!xmlIncollato.trim()"
            @click="imp.leggiTesto(xmlIncollato, imp.urlFonte.value || undefined)"
          >
            {{ t('import.read.readPasted') }}
          </BaseButton>
          <label class="text-sm">
            {{ t('import.read.orFile') }}
            <input type="file" accept=".xml,.rss,application/rss+xml,text/xml" @change="daFile" />
          </label>
        </div>
      </div>

      <!-- Reading errors here; the import's own, below by its buttons. -->
      <BaseAlert v-if="imp.errore.value && !imp.aperto.value" tono="pericolo" class="mt-3">
        {{ imp.errore.value }}
      </BaseAlert>

      <BaseAlert v-if="imp.lettura.value?.bloccato" tono="pericolo" class="mt-3">
        <strong>{{ t('import.locked.title') }}</strong>
        {{ t('import.locked.text') }}
        <template v-if="imp.lettura.value.proprietario">
          {{ t('import.locked.owner', { owner: imp.lettura.value.proprietario }) }}
        </template>
      </BaseAlert>
    </BaseCard>

    <template v-if="imp.aperto.value">
      <!-- ── 2. The key ── -->
      <BaseCard :title="t('podcastKey.title')">
        <div class="flex flex-col gap-3">
          <BaseAlert v-if="imp.stessoShow.value" tono="info">
            {{ t('import.key.resume', { title: imp.datiEsistenti.value?.title ?? '' }) }}
          </BaseAlert>
          <template v-else-if="imp.adottabile.value">
            <BaseAlert v-if="!imp.adotta.value" tono="avviso">
              {{ t('import.key.hasPodcast', { title: imp.datiEsistenti.value?.title ?? '' }) }}
              {{ t('import.adopt.offer') }}
            </BaseAlert>
            <BaseAlert v-else tono="info">
              {{ t('import.adopt.chosen', { title: imp.datiEsistenti.value?.title ?? '' }) }}
            </BaseAlert>
            <BaseAlert v-if="imp.adotta.value && imp.adozioneRischiosa.value" tono="pericolo">
              {{
                t('import.adopt.risky', {
                  guid: imp.datiEsistenti.value?.podcastGuid ?? '',
                })
              }}
              <ul v-if="imp.segniDistribuzione.value.length" class="mt-1 list-disc pl-5">
                <li v-for="s in imp.segniDistribuzione.value" :key="s">{{ s }}</li>
              </ul>
              <label class="mt-2 flex items-start gap-2">
                <input v-model="imp.confermaRischio.value" type="checkbox" class="mt-1" />
                <span>{{ t('import.adopt.confirm') }}</span>
              </label>
            </BaseAlert>
            <div class="flex flex-wrap gap-2">
              <BaseButton
                v-if="!imp.adotta.value"
                variant="primario"
                :disabled="imp.scheda.pubblicato.value"
                @click="imp.adottaScheda(true)"
              >
                {{ t('import.adopt.button') }}
              </BaseButton>
              <BaseButton
                v-else-if="!imp.scheda.pubblicato.value"
                variant="fantasma"
                @click="imp.adottaScheda(false)"
              >
                {{ t('import.adopt.cancel') }}
              </BaseButton>
            </div>
          </template>
          <BaseAlert
            v-if="
              imp.episodiNativi.value.length && (!imp.schedaEsistente.value || imp.adotta.value)
            "
            tono="avviso"
          >
            {{
              t('import.key.native', { n: imp.episodiNativi.value.length, title: imp.campi.titolo })
            }}
          </BaseAlert>
          <MediaChiavePodcast
            v-if="!imp.stessoShow.value && !imp.adotta.value"
            v-model="imp.sceltaChiave.value"
            :titolo="imp.campi.titolo"
            :immagine="imp.campi.immagine"
            :descrizione="imp.campi.descrizione"
            :blocco-questa="imp.bloccoQuesta.value"
            :prima-del-passaggio="imp.copiaCopertina"
            @creata="imp.chiaveDedicataCreata"
          />
        </div>
      </BaseCard>

      <!-- ── 3. The show ── -->
      <BaseCard :title="t('show.card.title')">
        <div class="flex flex-col gap-4">
          <p class="text-sm text-[var(--testo-tenue)]">
            {{
              t('import.show.identity', {
                guid: imp.aperto.value.podcast.podcastGuid ?? '—',
              })
            }}
            <template v-if="imp.aperto.value.podcast.podcastGuidCalcolato">
              {{ t('import.show.computed') }}
            </template>
          </p>
          <p v-if="imp.stessoShow.value" class="text-sm text-[var(--testo-tenue)]">
            {{ t('import.show.unchanged') }}
          </p>

          <template v-else>
            <p v-if="imp.adotta.value" class="text-sm text-[var(--testo-tenue)]">
              {{ t('import.adopt.fields') }}
            </p>
            <BaseField v-slot="{ id }" :label="t('show.card.name')" required>
              <BaseInput :id="id" v-model="imp.campi.titolo" />
            </BaseField>
            <BaseField
              v-slot="{ id }"
              :label="t('show.card.description')"
              required
              :info="t('import.show.plainText')"
            >
              <BaseTextarea :id="id" v-model="imp.campi.descrizione" :rows="4" />
            </BaseField>
            <BaseField v-slot="{ id }" :label="t('import.show.cover')" required>
              <BaseInput :id="id" v-model="imp.campi.immagine" />
            </BaseField>
            <div class="grid gap-3 sm:grid-cols-2">
              <BaseField v-slot="{ id }" :label="t('feedDetails.author')">
                <BaseInput :id="id" v-model="imp.campi.autore" />
              </BaseField>
              <BaseField v-slot="{ id }" :label="t('feedDetails.type')">
                <BaseSelect :id="id" v-model="imp.campi.tipo" :options="tipi" />
              </BaseField>
              <BaseField
                v-slot="{ id }"
                :label="t('show.card.language')"
                :info="t('show.card.languageInfo')"
              >
                <BaseInput :id="id" v-model="imp.campi.lingua" />
              </BaseField>
              <BaseField
                v-slot="{ id }"
                :label="t('show.card.email')"
                :info="t('show.card.emailInfo')"
              >
                <BaseInput :id="id" v-model="imp.campi.email" type="email" />
              </BaseField>
            </div>
            <p v-if="imp.campi.categoria" class="text-sm">
              {{ t('show.card.category') }}:
              <strong>{{ categoria }}</strong>
            </p>
          </template>

          <BaseAlert
            v-for="a in imp.aperto.value.avvisi"
            :key="a.codice + (a.episodio ?? '')"
            tono="avviso"
          >
            {{ avviso(a) }}
          </BaseAlert>
          <BaseAlert v-if="imp.aperto.value.nonRiportati.length" tono="avviso">
            {{ t('import.notCarried') }}
            <ul class="mt-1 list-disc pl-5">
              <li v-for="n in imp.aperto.value.nonRiportati" :key="n.tag">
                <code>{{ n.tag }}</code>
                — {{ doveUsato(n) }}
              </li>
            </ul>
          </BaseAlert>

          <!-- the split -->
          <div
            v-if="imp.aperto.value.podcast.valore && !imp.stessoShow.value"
            class="flex flex-col gap-2"
          >
            <p class="font-medium">{{ t('feedDetails.value') }}</p>
            <p class="text-sm text-[var(--testo-tenue)]">{{ t('import.value.hint') }}</p>
            <ul class="flex flex-col gap-1">
              <li
                v-for="(d, i) in imp.aperto.value.podcast.valore.destinatari"
                :key="d.indirizzo"
                class="flex flex-wrap items-center gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  :checked="!imp.destinatariEsclusi.value.has(i)"
                  :aria-label="t('import.value.include', { name: d.nome })"
                  @change="toggleDestinatario(i)"
                />
                <strong>{{ d.nome || '—' }}</strong>
                <code class="truncate">{{ d.indirizzo }}</code>
                <span>{{ t('import.value.share', { n: d.quota }) }}</span>
                <BaseBadge v-if="d.fee">{{ t('import.value.fee') }}</BaseBadge>
              </li>
            </ul>
            <BaseAlert v-if="!imp.valoreScheda.value" tono="avviso">
              {{ t('import.value.none') }}
            </BaseAlert>
          </div>

          <!-- where it already is -->
          <div v-if="!imp.stessoShow.value" class="flex flex-col gap-2">
            <p class="font-medium">{{ t('import.already.title') }}</p>
            <p class="text-sm text-[var(--testo-tenue)]">{{ t('import.already.hint') }}</p>
            <p v-if="spotifyNoto" class="text-sm">{{ t('import.already.spotify') }}</p>
            <div class="grid gap-2 sm:grid-cols-2">
              <BaseField
                v-for="p in piattaformeDaChiedere"
                :key="p.id"
                v-slot="{ id }"
                :label="p.nome"
              >
                <BaseInput
                  :id="id"
                  v-model="imp.giaDistribuito.value[p.id]"
                  placeholder="https://…"
                />
              </BaseField>
            </div>
          </div>
        </div>
      </BaseCard>

      <!-- ── 4. The episodes ── -->
      <BaseCard :title="t('import.episodes.title')" :subtitle="t('import.episodes.subtitle')">
        <div class="flex flex-col gap-3">
          <p class="text-sm">
            {{
              t('import.episodes.weight', {
                size: peso(imp.pesoLotto.value),
                limit: peso(imp.limite.value),
              })
            }}
            <template v-if="imp.aperto.value.episodiSenzaPeso">
              {{ t('import.episodes.noWeight', { n: imp.aperto.value.episodiSenzaPeso }) }}
            </template>
          </p>
          <BaseAlert v-if="imp.superaLimite.value" tono="avviso">
            {{ t('import.episodes.overLimit') }}
            <BaseButton size="sm" class="mt-2" @click="imp.proponiLottoNelLimite()">
              {{ t('import.episodes.fit') }}
            </BaseButton>
          </BaseAlert>

          <ul class="flex flex-col gap-2">
            <li
              v-for="e in imp.aperto.value.episodi"
              :key="chiaveEpisodio(e)"
              class="superficie flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-sm"
            >
              <input
                type="checkbox"
                :disabled="!e.audio"
                :checked="imp.lotto.value.has(chiaveEpisodio(e))"
                :aria-label="t('import.episodes.include', { title: e.titolo })"
                @change="toggleLotto(chiaveEpisodio(e))"
              />
              <span class="min-w-0 flex-1">
                <strong>{{ e.titolo }}</strong>
                <span class="block text-[var(--testo-tenue)]">
                  {{ data(e.publishedAt) }}
                  <template v-if="e.durata">· {{ durata(e.durata) }}</template>
                  <template v-if="e.stagione">
                    · {{ t('uploader.episode.season') }} {{ e.stagione }}
                  </template>
                  <template v-if="e.numero">
                    · {{ t('uploader.episode.number') }} {{ e.numero }}
                  </template>
                  <template v-if="e.tipoEpisodio && e.tipoEpisodio !== 'full'">
                    · {{ e.tipoEpisodio }}
                  </template>
                  <template v-if="e.audio?.peso">· {{ peso(e.audio.peso) }}</template>
                </span>
              </span>
              <BaseBadge v-if="imp.giaPresente(e)">{{ t('import.state.gia-presente') }}</BaseBadge>
              <BaseBadge v-if="!e.audio" tono="avviso">
                {{ t('import.episodes.noAudio') }}
              </BaseBadge>
              <span
                v-if="imp.avanzamento.value[chiaveEpisodio(e)]"
                class="w-full text-sm"
                :class="
                  imp.avanzamento.value[chiaveEpisodio(e)]!.stato === 'errore' &&
                  'text-[var(--pericolo)]'
                "
              >
                {{ etichettaStato(imp.avanzamento.value[chiaveEpisodio(e)]!.stato) }}
                <template v-for="n in imp.avanzamento.value[chiaveEpisodio(e)]!.note" :key="n">
                  · {{ n }}
                </template>
              </span>
              <div v-if="attesa(e)" class="flex w-full flex-wrap gap-2">
                <label
                  v-if="attesa(e)!.audio"
                  class="filebtn"
                  :class="imp.inImport.value && 'pointer-events-none opacity-60'"
                >
                  {{ t('import.episodes.attachAudio') }}
                  <input
                    type="file"
                    accept="audio/*"
                    class="sr-only"
                    :disabled="imp.inImport.value"
                    @change="allegaFile(e, 'audio', $event)"
                  />
                </label>
                <BaseButton
                  size="sm"
                  variant="fantasma"
                  :disabled="imp.inImport.value"
                  @click="imp.conUrlOriginale(e)"
                >
                  {{ t('import.episodes.useOriginal') }}
                </BaseButton>
              </div>
            </li>
          </ul>

          <BaseAlert v-if="restatiAllOriginale" tono="info">
            {{ t('import.episodes.leftOriginal') }}
            <NuxtLink to="/podcast/episodes" class="underline">
              {{ t('podcast.tabs.episodes') }}
            </NuxtLink>
          </BaseAlert>
        </div>
      </BaseCard>

      <!-- ── 5. Publishing ── -->
      <BaseCard :title="t('import.publish.title')">
        <div class="flex flex-col gap-3">
          <BaseAlert v-if="identita.motivoNonFirmabile" tono="avviso">
            {{ identita.motivoNonFirmabile }}
          </BaseAlert>
          <p class="text-sm text-[var(--testo-tenue)]">{{ t('import.publish.signatures') }}</p>

          <div class="flex flex-wrap items-center gap-2">
            <BaseButton
              v-if="!imp.stessoShow.value"
              variant="primario"
              :loading="imp.inScheda.value"
              :disabled="
                !identita.puoFirmare || !imp.chiavePronta.value || imp.scheda.pubblicato.value
              "
              @click="imp.pubblicaScheda()"
            >
              {{ imp.adotta.value ? t('import.publish.adoptCard') : t('import.publish.card') }}
            </BaseButton>
            <BaseButton
              variant="primario"
              :loading="imp.inImport.value"
              :disabled="
                !identita.puoFirmare ||
                !schedaPronta ||
                imp.lotto.value.size === 0 ||
                imp.superaLimite.value
              "
              @click="imp.importaEpisodi()"
            >
              {{ t('import.publish.episodes', { n: imp.lotto.value.size }) }}
            </BaseButton>
          </div>
          <BaseAlert v-for="n in imp.noteScheda.value" :key="n" tono="avviso">{{ n }}</BaseAlert>
          <BaseAlert v-if="imp.scheda.errore.value" tono="pericolo">
            {{ imp.scheda.errore.value }}
          </BaseAlert>
          <PublishResult
            v-if="imp.scheda.invio.esito.value"
            :esito="imp.scheda.invio.esito.value"
          />
          <BaseAlert v-if="imp.errore.value && imp.aperto.value" tono="pericolo">
            {{ imp.errore.value }}
          </BaseAlert>
          <p v-if="imp.fase.value" class="text-sm" aria-live="polite">{{ imp.fase.value }}</p>
          <p class="text-sm text-[var(--testo-tenue)]">
            {{ t('import.publish.then') }}
            <NuxtLink to="/podcast/feed" class="text-[var(--link)] underline">
              {{ t('podcast.tabs.feed') }}
            </NuxtLink>
          </p>
        </div>
      </BaseCard>
    </template>
  </div>
</template>

<style scoped>
.filebtn {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--bordo);
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
</style>
