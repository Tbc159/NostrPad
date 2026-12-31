<script setup lang="ts">
/**
 * Podcast → Episodes → one episode: `?guid=…`, its GUID in the feed. The event
 * id would not do: it changes at every save.
 */
const { t } = useI18n()
useHead({ title: () => `${t('nav.podcast')} · ${t('brand')}` })
const route = useRoute()
const guid = computed(() => String(route.query.guid ?? ''))
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex justify-end">
      <BackButton fallback="/podcast/episodes" />
    </div>
    <ClientOnly>
      <MediaSchedaEpisodio :key="guid" :guid="guid" />
    </ClientOnly>
  </div>
</template>
