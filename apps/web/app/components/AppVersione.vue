<script setup lang="ts">
import type { InfoVersione } from '~/utils/versione'

/**
 * The running version at the foot of the page: version, commit and a link to
 * the source, so that a published copy can be told apart and checked against
 * the repository.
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
  <p class="versione">
    <span :title="t('version.built', { date: costruita })">
      NostrPad
      <a v-if="commit" :href="commit" target="_blank" rel="noopener">{{ etichetta }}</a>
      <template v-else>{{ etichetta }}</template>
    </span>
    <template v-if="info.repository">
      ·
      <a :href="info.repository" target="_blank" rel="noopener">{{ t('version.source') }}</a>
    </template>
  </p>
</template>

<style scoped>
.versione {
  margin-top: 40px;
  font-size: 12px;
  color: var(--testo-tenue);
  text-align: center;
}
.versione a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
