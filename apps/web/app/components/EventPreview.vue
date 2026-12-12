<script setup lang="ts">
import type { EventTemplate, NostrEvent } from '@nmc/nostr-core'

const props = defineProps<{
  template: EventTemplate | null
  firmato: NostrEvent | null
  /** Folded under «Event preview · kind N», as at the bottom of a form. */
  chiuso?: boolean
}>()

const { t } = useI18n()
const mostrato = computed(() => props.firmato ?? props.template)
const json = computed(() => (mostrato.value ? JSON.stringify(mostrato.value, null, 2) : ''))

const copiato = ref(false)
async function copia(): Promise<void> {
  try {
    await navigator.clipboard.writeText(json.value)
    copiato.value = true
    setTimeout(() => (copiato.value = false), 1500)
  } catch {
    // Clipboard denied by the browser: the JSON stays selectable all the same.
  }
}
</script>

<template>
  <component :is="chiuso ? 'details' : 'div'" v-if="mostrato" :class="chiuso ? 'previewd' : ''">
    <summary v-if="chiuso">{{ t('preview.title') }} · kind {{ mostrato.kind }}</summary>
    <div class="flex flex-col gap-3" :class="chiuso ? 'pb-3' : ''">
      <div class="flex flex-wrap items-center gap-2">
        <BaseBadge :tono="firmato ? 'successo' : 'neutro'">
          {{ firmato ? t('preview.signed') : t('preview.unsigned') }}
        </BaseBadge>
        <BaseBadge>kind {{ mostrato.kind }}</BaseBadge>
        <BaseBadge>{{ mostrato.tags.length }} tag</BaseBadge>
        <BaseButton size="sm" variant="fantasma" class="ml-auto" @click="copia">
          {{ copiato ? t('eventActions.copied') : t('eventActions.copyJson') }}
        </BaseButton>
      </div>

      <pre
        class="max-h-96 overflow-auto rounded-xl bg-[var(--sfondo-alt)] p-3 font-mono text-xs leading-relaxed"
        >{{ json }}</pre>

      <BaseAlert v-if="firmato" tono="info">
        {{ t('preview.signedNote') }}
      </BaseAlert>
    </div>
  </component>
</template>

<style scoped>
.previewd {
  border: 1px solid var(--bordo);
  border-radius: 14px;
  padding: 0 14px;
  background: var(--superficie);
}
.previewd > summary {
  display: flex;
  align-items: center;
  min-height: 44px;
  font-weight: 600;
  cursor: pointer;
}
</style>
