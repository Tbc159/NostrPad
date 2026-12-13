<script setup lang="ts">
const { t } = useI18n()
useHead({ title: () => `${t('nav.longArticles')} · ${t('brand')}` })

/**
 * The 30024s are read too: NIP-23 declares them deprecated, but whoever has
 * used other clients has some, and not showing them would make texts the user
 * knows they wrote disappear.
 */
const elenco = useEventiPropri([30023, 30024], { limite: 100 })
const bozzeLocali = useBozzeLocali()
const bozzeRemote = useBozzeRemote()

const pubblicati = computed(() => elenco.eventi.value.filter((e) => e.kind === 30023))
const legacy = computed(() => elenco.eventi.value.filter((e) => e.kind === 30024))

function identificatoreDi(tags: string[][]): string {
  return tags.find((t) => t[0] === 'd')?.[1] ?? ''
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-3xl font-bold tracking-tight">{{ t('nav.longArticles') }}</h1>
        <p class="mt-1 text-[var(--testo-tenue)]">{{ t('articles.lead') }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <BaseButton
          size="sm"
          variant="fantasma"
          :loading="elenco.caricamento.value"
          @click="elenco.carica()"
        >
          {{ t('common.refresh') }}
        </BaseButton>
        <BaseButton to="/long-articles/new" variant="primario">{{ t('articles.new') }}</BaseButton>
      </div>
    </div>

    <BaseAlert v-if="elenco.errore.value" tono="pericolo">{{ elenco.errore.value }}</BaseAlert>

    <ClientOnly>
      <div
        v-if="bozzeLocali.bozze.value.length || bozzeRemote.bozze.value.length"
        class="grid gap-4 md:grid-cols-2"
      >
        <BaseCard :title="t('articles.localDrafts')" :subtitle="t('articles.localDraftsHint')">
          <p v-if="!bozzeLocali.bozze.value.length" class="text-sm text-[var(--testo-tenue)]">
            {{ t('articles.noDrafts') }}
          </p>
          <ul v-else class="flex flex-col gap-2">
            <li
              v-for="b in bozzeLocali.bozze.value"
              :key="b.identifier"
              class="flex flex-wrap items-center gap-2"
            >
              <span class="min-w-0 flex-1 truncate">{{ b.title || b.identifier }}</span>
              <span class="text-xs text-[var(--testo-tenue)]">
                {{ tempoRelativo(new Date(b.salvataAlle)) }}
              </span>
              <BaseButton
                size="sm"
                :to="`/long-articles/new?d=${encodeURIComponent(b.identifier)}&da=locale`"
              >
                {{ t('articles.resume') }}
              </BaseButton>
              <BaseButton
                size="sm"
                variant="fantasma"
                :aria-label="t('articles.delete')"
                @click="bozzeLocali.elimina(b.identifier)"
              >
                ×
              </BaseButton>
            </li>
          </ul>
        </BaseCard>

        <BaseCard
          :title="t('articles.encryptedDrafts')"
          :subtitle="t('articles.encryptedDraftsHint')"
        >
          <p v-if="!bozzeRemote.bozze.value.length" class="text-sm text-[var(--testo-tenue)]">
            {{ t('articles.noDrafts') }}
          </p>
          <ul v-else class="flex flex-col gap-2">
            <li
              v-for="b in bozzeRemote.bozze.value"
              :key="b.involucro"
              class="flex flex-wrap items-center gap-2"
            >
              <span class="min-w-0 flex-1 truncate">{{ b.titolo }}</span>
              <span class="text-xs text-[var(--testo-tenue)]">
                {{ tempoRelativo(new Date(b.aggiornataAl * 1000)) }}
              </span>
              <BaseButton
                v-if="b.identificatore"
                size="sm"
                :to="`/long-articles/new?d=${encodeURIComponent(b.identificatore)}&da=cifrata`"
              >
                {{ t('articles.resume') }}
              </BaseButton>
              <BaseButton
                size="sm"
                variant="fantasma"
                :aria-label="t('articles.delete')"
                @click="bozzeRemote.elimina(b)"
              >
                ×
              </BaseButton>
            </li>
          </ul>
          <BaseAlert v-if="bozzeRemote.errore.value" tono="pericolo">
            {{ bozzeRemote.errore.value }}
          </BaseAlert>
        </BaseCard>
      </div>

      <h2 v-if="pubblicati.length" class="text-xl font-semibold">{{ t('articles.published') }}</h2>

      <SenzaIdentita v-if="elenco.senzaIdentita.value" :cosa="t('articles.what')" />

      <div
        v-else-if="elenco.caricamento.value && !elenco.eventi.value.length"
        class="flex flex-col gap-3"
      >
        <div
          v-for="n in 2"
          :key="n"
          class="superficie h-32 animate-pulse rounded-[var(--raggio)] border"
        />
      </div>

      <BaseCard v-else-if="!elenco.eventi.value.length">
        <div class="flex flex-col items-center gap-3 py-6 text-center">
          <p class="text-[var(--testo-tenue)]">{{ t('articles.none') }}</p>
          <BaseButton to="/long-articles/new" variant="primario">
            {{ t('articles.first') }}
          </BaseButton>
        </div>
      </BaseCard>

      <template v-else>
        <section v-if="pubblicati.length" class="flex flex-col gap-3">
          <div v-for="e in pubblicati" :key="e.id" class="flex flex-col gap-1">
            <EventKindRenderer :evento="e" />
            <p class="pl-1">
              <NuxtLink
                :to="`/long-articles/new?d=${encodeURIComponent(identificatoreDi(e.tags))}`"
                class="text-sm text-[var(--link)] underline"
              >
                {{ t('articles.edit') }} →
              </NuxtLink>
            </p>
          </div>
        </section>

        <section v-if="legacy.length" class="flex flex-col gap-3">
          <h2 class="text-sm font-semibold text-[var(--testo-tenue)]">
            {{ t('articles.legacy') }}
          </h2>
          <BaseAlert tono="avviso">{{ t('articles.legacyWarning') }}</BaseAlert>
          <EventKindRenderer v-for="e in legacy" :key="e.id" :evento="e" />
        </section>
      </template>
    </ClientOnly>
  </div>
</template>
