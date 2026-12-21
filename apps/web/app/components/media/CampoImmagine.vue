<script setup lang="ts">
import { listBlobs, uploadBlob, type BlobDescriptor } from '@nmc/nostr-core'

/**
 * The «image» field: an address, but without having to go and fetch it
 * elsewhere.
 *
 * The address alone was enough to publish, not to work: whoever did not have
 * the link ready had to open the media section, upload the file, copy the URL
 * and come back here. Three steps for something that fits in one. Here the
 * file is uploaded from where it is needed, and the ones already on Blossom
 * are chosen from a list — because «a photo I have uploaded already» is the
 * commonest case, not the rare one.
 *
 * No constraint on the shape: unlike a podcast's cover, which the platforms
 * demand be square, for an article NIP-23 says nothing and imposing a crop
 * would be a rule invented by us.
 *
 * The list comes from Blossom (BUD-12), not from your own events: it includes
 * the files uploaded and not yet published, which are precisely the ones being
 * looked for. Some servers ask for a signed authorization to list, and
 * `listBlobs` asks for one only when the server demands it.
 */

withDefaults(
  defineProps<{
    label: string
    hint?: string
    required?: boolean
    /** The frame's shape, as CSS `aspect-ratio`: «16/9» for a cover, «1» for a picture. */
    proporzione?: string
    /** The suggested size, written in the empty frame: «1600 × 900». */
    misura?: string
  }>(),
  { hint: undefined, required: false, proporzione: '16/9', misura: '' },
)

const url = defineModel<string>({ default: '' })
const { t } = useI18n()

const identita = useIdentity()
const config = useClientConfig()
const server = computed(() => config.value.blossomServers)
const puoCaricare = computed(() => identita.puoFirmare && server.value.length > 0)

// ── Uploading ─────────────────────────────────────────────────────────────
const inCorso = ref(false)
const errore = ref<string | null>(null)

async function carica(evento: Event): Promise<void> {
  const target = evento.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (!file) return
  const destinazione = server.value[0]
  if (!destinazione || !identita.puoFirmare) return

  inCorso.value = true
  errore.value = null
  try {
    const descrittore = await uploadBlob(destinazione, file, {
      firma: (t) => identita.firma(t),
      pubkey: identita.pubkey ?? '',
      mime: file.type || 'application/octet-stream',
      nome: file.name,
    })
    url.value = descrittore.url
    // Just uploaded, it has to appear in the list too: it is re-read on the
    // next opening, but in the meantime it is added at the top.
    if (elenco.value) elenco.value = [descrittore, ...elenco.value]
  } catch (e) {
    errore.value = t('image.notUploaded', { reason: e instanceof Error ? e.message : String(e) })
  } finally {
    inCorso.value = false
  }
}

// ── The list of the ones already on Blossom ───────────────────────────────
const galleriaAperta = ref(false)
const elenco = ref<BlobDescriptor[] | null>(null)
const elencoInCorso = ref(false)
/** One message per server that did not answer: better to say so than to show fewer files unexplained. */
const problemiElenco = ref<string[]>([])

async function leggiElenco(): Promise<void> {
  if (!identita.pubkey) return
  elencoInCorso.value = true
  problemiElenco.value = []
  try {
    const risultati = await Promise.all(
      server.value.map(async (s) => {
        try {
          return await listBlobs(s, identita.pubkey as string, {
            ...(identita.puoFirmare ? { firma: (t) => identita.firma(t) } : {}),
            ...(identita.pubkey ? { pubkeyFirma: identita.pubkey } : {}),
          })
        } catch (e) {
          problemiElenco.value.push(
            `${new URL(s).host}: ${e instanceof Error ? e.message : String(e)}`,
          )
          return [] as BlobDescriptor[]
        }
      }),
    )
    // Images only, the most recent first, no duplicates between servers (the
    // same file mirrored on two servers has the same hash).
    const viste = new Set<string>()
    elenco.value = risultati
      .flat()
      .filter((b) => b.type?.startsWith('image/'))
      .sort((a, b) => (b.uploaded ?? 0) - (a.uploaded ?? 0))
      .filter((b) => !viste.has(b.sha256) && viste.add(b.sha256))
  } finally {
    elencoInCorso.value = false
  }
}

async function apriGalleria(): Promise<void> {
  galleriaAperta.value = !galleriaAperta.value
  if (galleriaAperta.value && elenco.value === null) await leggiElenco()
}

const scegli = (b: BlobDescriptor): void => {
  url.value = b.url
  galleriaAperta.value = false
}

const pesoLeggibile = (byte: number | undefined): string =>
  byte === undefined
    ? ''
    : byte > 1024 * 1024
      ? `${(byte / 1024 / 1024).toFixed(1)} MB`
      : `${Math.round(byte / 1024)} kB`
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-1">
      <h3 class="text-lg font-semibold">
        {{ label }}
        <span v-if="required" class="text-[var(--pericolo)]" aria-hidden="true">*</span>
      </h3>
      <p v-if="hint" class="text-sm text-[var(--testo-tenue)]">{{ hint }}</p>
    </div>

    <!-- The frame: the image once there is one, the suggested size until then. -->
    <div class="thumb" :style="{ aspectRatio: proporzione }">
      <img v-if="url.trim()" :src="url" alt="" />
      <span v-else>{{ misura }}</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <label class="upload" :class="!puoCaricare || inCorso ? 'opacity-50' : 'cursor-pointer'">
        {{ inCorso ? t('image.uploading') : t('image.uploadFile') }}
        <input
          type="file"
          accept="image/*"
          class="sr-only"
          :disabled="!puoCaricare || inCorso"
          @change="carica"
        />
      </label>
      <BaseButton size="sm" :disabled="!identita.pubkey" @click="apriGalleria">
        <AppIcon name="media" :size="18" />
        {{ t('image.fromMedia') }}
      </BaseButton>
      <slot name="azioni" />
      <button
        v-if="url.trim()"
        type="button"
        class="text-sm text-[var(--link)] underline"
        @click="url = ''"
      >
        {{ t('image.remove') }}
      </button>
    </div>

    <BaseInput
      v-model="url"
      :aria-label="label"
      :placeholder="t('image.urlPlaceholder')"
      class="text-sm"
    />

    <BaseAlert v-if="errore" tono="pericolo">{{ errore }}</BaseAlert>

    <!-- ── The images already on Blossom ── -->
    <BaseDialog
      :open="galleriaAperta"
      :label="t('image.yourMedia')"
      @close="galleriaAperta = false"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-xl font-semibold">{{ t('image.yourMedia') }}</h2>
        <BaseBadge v-if="elencoInCorso">{{ t('image.reading') }}</BaseBadge>
        <BaseBadge v-else-if="elenco">{{ elenco.length }}</BaseBadge>
        <BaseButton
          size="sm"
          variant="fantasma"
          :loading="elencoInCorso"
          class="ml-auto"
          @click="leggiElenco"
        >
          {{ t('common.refresh') }}
        </BaseButton>
        <BaseButton
          size="sm"
          variant="fantasma"
          :aria-label="t('picker.cancel')"
          @click="galleriaAperta = false"
        >
          ×
        </BaseButton>
      </div>

      <ul v-if="elenco?.length" class="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <li v-for="b in elenco" :key="b.sha256">
          <button
            type="button"
            class="superficie w-full overflow-hidden rounded-xl border text-left"
            :class="b.url === url ? 'border-[var(--accento)]' : ''"
            @click="scegli(b)"
          >
            <img :src="b.url" alt="" loading="lazy" class="h-28 w-full object-cover" />
            <span class="block px-2 py-1 text-[0.7rem] text-[var(--testo-tenue)]">
              {{ b.type?.replace('image/', '') }} · {{ pesoLeggibile(b.size) }}
            </span>
          </button>
        </li>
      </ul>
      <p v-else-if="!elencoInCorso" class="text-sm text-[var(--testo-tenue)]">
        {{ t('image.none') }}
      </p>

      <ul
        v-if="problemiElenco.length"
        class="flex flex-col gap-1 text-xs text-[var(--testo-tenue)]"
      >
        <li v-for="p in problemiElenco" :key="p">{{ p }}</li>
      </ul>
    </BaseDialog>

    <p v-if="!puoCaricare" class="text-xs text-[var(--testo-tenue)]">
      {{ t('image.cannotUpload') }}
    </p>
  </div>
</template>

<style scoped>
.upload {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--bordo);
  border-radius: 999px;
  background: var(--superficie);
  font-size: 14px;
  font-weight: 600;
}
.upload:focus-within {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}
.thumb {
  position: relative;
  display: flex;
  align-items: flex-end;
  overflow: hidden;
  padding: 10px;
  border-radius: 14px;
  background: linear-gradient(135deg, var(--link-tenue), var(--accento-tenue));
  font-size: 12px;
  color: var(--testo);
}
/*
 * The image fills the whole frame, padding included. Laid over it rather than
 * widened past the padding: Tailwind's base caps every image at 100% of its
 * container, which left a 20px stripe of the background on the right.
 */
.thumb img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
