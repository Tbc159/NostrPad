<script setup lang="ts">
import type { InfoVersione } from '~/utils/versione'

/**
 * The foot of every page, the public ones and the app's: the mark, the
 * running version and the link to the source.
 *
 * The version says which state of the repository a published copy was built
 * from: «v0.1.0 · <commit>», linking that commit, with a mark when the build
 * had uncommitted changes, and the build date on hover (see
 * `compiler/versione.ts`).
 */
const { t } = useI18n()
const info = useAppConfig().versione as InfoVersione

const etichetta = computed(() =>
  etichettaVersione(info, {
    modificato: t('version.modified'),
    senzaCommit: t('version.noCommit'),
  }),
)
const commit = computed(() => urlCommit(info))
const costruita = computed(() =>
  new Date(info.build).toLocaleString(linguaDate(), { dateStyle: 'medium', timeStyle: 'short' }),
)
</script>

<template>
  <footer class="piede">
    <span class="marchio">
      <BrandLogo :size="20" />
      {{ t('brand') }}
      <span class="versione" :title="t('version.built', { date: costruita })">
        <a v-if="commit" :href="commit" target="_blank" rel="noopener">{{ etichetta }}</a>
        <template v-else>{{ etichetta }}</template>
      </span>
    </span>
    <span>
      {{ t('home.footer') }}
      <template v-if="info.repository">
        ·
        <a :href="info.repository" target="_blank" rel="noopener">{{ t('version.source') }}</a>
      </template>
    </span>
  </footer>
</template>

<style scoped>
.piede {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 56px;
  padding-top: 20px;
  border-top: 1px solid var(--bordo);
  font-size: 14px;
  color: var(--testo-tenue);
}
.marchio {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.versione {
  font-size: 12px;
}
.piede a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
