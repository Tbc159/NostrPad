<script setup lang="ts">
import {
  ServerNonLeggibili,
  TIPO_AUDIO,
  dataNelFeed,
  fileSuBlossom,
  guidNelFeed,
  podcastEpisodeDefinition,
  scaricaFile,
  scaricaImmagine,
  sostituisciFileEpisodio,
  type FileSostitutivi,
  type NostrEvent,
} from '@nmc/nostr-core'

import { useMediaManager } from '~/stores/mediamanager'

/**
 * The episodes on this key, and where their files live. Each one opens its own
 * card, where its fields and files are changed.
 *
 * An import that could not copy a file leaves the episode playing from the old
 * host, which keeps the podcast tied to an account the creator meant to
 * leave: those come first, and can be copied to Blossom all together.
 */

const { t } = useI18n()
const identita = useIdentity()
const blossom = useBlossom()
const episodi = useEpisodi()
const servizio = useMediaManager()

interface Riga {
  evento: NostrEvent
  guid: string
  titolo: string
  data: number
  durata?: number
  audio?: string
  audioMime?: string
  audioPeso?: number
  audioNome?: string
  immagine?: string
  /** The hosts that are not Blossom, for the label «still depends on …». */
  altrove: string[]
}

const suBlossom = (url: string): boolean => fileSuBlossom(url, blossom.server.value)

const host = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

const righe = computed<Riga[]>(() =>
  episodi.episodi.value
    .flatMap((evento): Riga[] => {
      try {
        const p = podcastEpisodeDefinition.parse(evento)
        const audio = p.audio[0]?.url
        const audioMime = p.audio[0]?.mime
        const audioPeso = p.audio[0]?.size
        const audioNome = p.audio[0]?.name
        const file = [audio, p.image].filter((u): u is string => !!u)
        return [
          {
            evento,
            guid: guidNelFeed(evento),
            titolo: p.title,
            data: dataNelFeed(evento),
            ...(p.duration ? { durata: p.duration } : {}),
            ...(audio ? { audio } : {}),
            ...(audioMime ? { audioMime } : {}),
            ...(audioPeso ? { audioPeso } : {}),
            ...(audioNome ? { audioNome } : {}),
            ...(p.image ? { immagine: p.image } : {}),
            altrove: [...new Set(file.filter((u) => !suBlossom(u)).map(host))],
          },
        ]
      } catch {
        return []
      }
    })
    // The ones still on the old host first: they are the work left to do.
    .sort((a, b) => Number(b.altrove.length > 0) - Number(a.altrove.length > 0)),
)

const quando = (secondi: number): string =>
  new Date(secondi * 1000).toLocaleDateString(linguaDate(), { dateStyle: 'medium' })

const stato = ref<Record<string, { tono: 'info' | 'successo' | 'pericolo'; testo: string }>>({})

/*
 * ── Copying to Blossom every file still on the old host ──
 *
 * Done once, after an import that could not copy the files (a server without
 * CORS, a service not configured yet): each file is downloaded from its old
 * address — directly or through the service — uploaded to Blossom, and the
 * episode is published again with the same GUID and date, as a save from its
 * card does.
 * The new episodes are born on Blossom, so this is not meant to be run again.
 * A server that lets no file be read is given up on at the first one: its
 * other files are not tried, and the summary says which servers.
 */
const daCopiare = computed(() => righe.value.filter((r) => r.altrove.length > 0))
const copiaInCorso = ref(false)
const fase = ref<string | null>(null)
const riepilogo = ref<{ copiati: number; falliti: number; server: string[] } | null>(null)

async function copiaTuttiSuBlossom(): Promise<void> {
  if (!identita.puoFirmare) {
    riepilogo.value = null
    fase.value = identita.motivoNonFirmabile ?? t('episodes.needSigner')
    return
  }
  if (blossom.motivoNonCaricabile.value) {
    fase.value = blossom.motivoNonCaricabile.value
    return
  }
  copiaInCorso.value = true
  riepilogo.value = null
  const memoria = new ServerNonLeggibili()
  const opzioniDownload = { mediaManager: servizio.client }
  let copiati = 0
  let falliti = 0

  // A snapshot: every republished episode changes `righe`.
  for (const riga of [...daCopiare.value]) {
    const id = riga.evento.id
    const scrivi = (tono: 'info' | 'successo' | 'pericolo', testo: string) => {
      stato.value = { ...stato.value, [id]: { tono, testo } }
    }
    const nuovi: FileSostitutivi = {}
    const problemi: string[] = []
    // About files that were copied: said even when everything went well.
    const avvisi: string[] = []

    const copia = async (url: string, tipo: 'audio' | 'immagine'): Promise<string | null> => {
      const giaRifiutato = memoria.motivo(url)
      if (giaRifiutato) {
        problemi.push(t('import.sameServer', { host: host(url), why: giaRifiutato }))
        return null
      }
      try {
        fase.value = t('episodes.copying', { title: riga.titolo })
        const scaricato =
          tipo === 'audio'
            ? await scaricaFile(url, TIPO_AUDIO, opzioniDownload)
            : await scaricaImmagine(url, opzioniDownload)
        const { blob } = scaricato
        const mime =
          (tipo === 'audio' ? riga.audioMime : undefined) ||
          blob.type ||
          (tipo === 'audio' ? 'audio/mpeg' : 'image/jpeg')
        const nome = decodeURIComponent(new URL(url).pathname.split('/').pop() || tipo)
        const prima = await blossom.chiedi(blob.size, mime)
        if (prima.esito === 'rifiutato') throw new Error(prima.motivo)
        const { descrittore } = await blossom.carica(blob, { mime, nome })
        avvisi.push(
          ...avvisiIntegrita(scaricato, nome, tipo === 'audio' ? riga.audioPeso : undefined, t),
        )
        if (tipo === 'audio') {
          nuovi.audio = {
            url: descrittore.url,
            mime,
            ...((descrittore.size ?? riga.audioPeso)
              ? { size: descrittore.size ?? riga.audioPeso }
              : {}),
            name: riga.audioNome ?? nome,
          }
        }
        return descrittore.url
      } catch (e) {
        memoria.ricorda(url, e)
        problemi.push(e instanceof Error ? e.message : String(e))
        return null
      }
    }

    if (riga.audio && !suBlossom(riga.audio)) await copia(riga.audio, 'audio')
    if (riga.immagine && !suBlossom(riga.immagine)) {
      const url = await copia(riga.immagine, 'immagine')
      if (url) nuovi.immagine = url
    }

    if (!nuovi.audio && nuovi.immagine === undefined) {
      falliti += 1
      scrivi('pericolo', problemi.join(' · '))
      continue
    }
    try {
      fase.value = t('episodes.signing', { title: riga.titolo })
      const { firmato, avviso } = await episodi.ripubblica(
        sostituisciFileEpisodio(riga.evento, nuovi, Math.floor(Date.now() / 1000)),
      )
      copiati += 1
      const note = [...problemi, ...avvisi, ...(avviso ? [avviso] : [])]
      stato.value = {
        ...stato.value,
        [firmato.id]: {
          tono: note.length ? 'info' : 'successo',
          testo: [t('episodes.copied'), ...note].join(' · '),
        },
      }
    } catch (e) {
      falliti += 1
      scrivi('pericolo', [...problemi, e instanceof Error ? e.message : String(e)].join(' · '))
    }
  }

  riepilogo.value = { copiati, falliti, server: memoria.host }
  fase.value = null
  copiaInCorso.value = false
}
</script>

<template>
  <div v-if="identita.pubkey" class="flex flex-col gap-3">
    <p v-if="episodi.caricamento.value && !righe.length" class="text-sm">
      {{ t('episodes.loading') }}
    </p>
    <BaseCard v-else-if="!righe.length">
      <p class="text-[var(--testo-tenue)]">{{ t('episodes.none') }}</p>
    </BaseCard>
    <template v-else>
      <p class="text-sm text-[var(--testo-tenue)]">
        {{ t('episodes.count', { n: righe.length }) }}
      </p>
      <BaseCard v-if="daCopiare.length || riepilogo">
        <div class="flex flex-col gap-3">
          <template v-if="daCopiare.length">
            <p class="text-sm">{{ t('episodes.copyAllInfo', { n: daCopiare.length }) }}</p>
            <p v-if="!servizio.client" class="text-sm text-[var(--testo-tenue)]">
              {{ t('episodes.copyNoService') }}
            </p>
            <div>
              <BaseButton
                variant="primario"
                :loading="copiaInCorso"
                :disabled="copiaInCorso || !identita.puoFirmare"
                @click="copiaTuttiSuBlossom"
              >
                {{ t('episodes.copyAll', { n: daCopiare.length }) }}
              </BaseButton>
            </div>
          </template>
          <p v-if="fase" class="text-sm" aria-live="polite">{{ fase }}</p>
          <BaseAlert v-if="riepilogo" :tono="riepilogo.falliti ? 'avviso' : 'successo'">
            {{ t('episodes.copySummary', { ok: riepilogo.copiati, ko: riepilogo.falliti }) }}
            <template v-if="riepilogo.server.length">
              {{ t('episodes.copyServers', { list: riepilogo.server.join(', ') }) }}
            </template>
            <template v-if="riepilogo.copiati">
              {{ t('episodes.copyThenFeed') }}
              <NuxtLink to="/podcast/feed" class="text-[var(--link)] underline">
                {{ t('podcast.tabs.feed') }}
              </NuxtLink>
            </template>
          </BaseAlert>
        </div>
      </BaseCard>
      <ul class="flex flex-col gap-3">
        <li v-for="r in righe" :key="r.evento.id" class="item">
          <span class="bub"><AppIcon name="mic" /></span>
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <NuxtLink
              :to="{ path: '/podcast/episodes/edit', query: { guid: r.guid } }"
              class="apri"
            >
              {{ r.titolo }}
            </NuxtLink>
            <span class="text-sm text-[var(--testo-tenue)]">
              {{ quando(r.data) }}
              <template v-if="r.durata">· {{ formatoDurata(r.durata) }}</template>
              <template v-if="r.audio">
                · {{ t('episodes.audioOn', { host: host(r.audio) }) }}
              </template>
            </span>
            <span v-if="r.altrove.length">
              <BaseBadge tono="avviso">
                {{ t('episodes.stillOn', { hosts: r.altrove.join(', ') }) }}
              </BaseBadge>
            </span>
            <BaseAlert v-if="stato[r.evento.id]" :tono="stato[r.evento.id]!.tono">
              {{ stato[r.evento.id]!.testo }}
            </BaseAlert>
          </div>
          <div class="flex flex-col items-end gap-2">
            <BaseBadge v-if="!r.altrove.length" tono="successo">Blossom</BaseBadge>
            <span class="modifica" aria-hidden="true">
              <AppIcon name="edit" />
              {{ t('episodes.edit') }}
            </span>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.item {
  position: relative;
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 16px;
  border: 1px solid var(--bordo);
  border-radius: var(--raggio);
  background: var(--superficie);
  box-shadow: var(--ombra);
}
.bub {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 999px;
  background: var(--accento-tenue);
  color: var(--accento-forte);
}
.item:hover {
  border-color: var(--accento-forte);
}
.apri {
  font-weight: 700;
  color: inherit;
  text-decoration: none;
}
/* The whole row opens the episode, while the link stays its title. */
.apri::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: var(--raggio);
}
.apri:focus-visible {
  outline: none;
}
.apri:focus-visible::after {
  outline: 2px solid var(--accento-forte);
  outline-offset: 2px;
}
.modifica {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--testo-tenue);
  white-space: nowrap;
}
.modifica :deep(svg) {
  width: 16px;
  height: 16px;
}
</style>
