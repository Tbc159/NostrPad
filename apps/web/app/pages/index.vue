<script setup lang="ts">
import type { IconName } from '~/utils/icons'

/**
 * The public home: what NostrPad does today, what is coming, and the two ways
 * in — a new key (the guide) or a key you already have (the sign-in dialog).
 * Everybody lands here, signed in or not: «Sign in» takes whoever is signed in
 * already straight to the app, and the others through the dialog first.
 */
definePageMeta({ layout: 'public' })
const { t } = useI18n()
useHead({ title: () => `${t('brand')} · ${t('home.tagline')}` })
const signIn = useSignIn()

const features: { icon: IconName; key: string }[] = [
  { icon: 'note', key: 'writing' },
  { icon: 'cal', key: 'events' },
  { icon: 'media', key: 'media' },
  { icon: 'mic', key: 'podcast' },
  { icon: 'key', key: 'key' },
  { icon: 'relay', key: 'settings' },
]
const soon = ['delegated', 'domains', 'lightning', 'imageEditing']
</script>

<template>
  <div class="contents">
    <section class="hero">
      <div class="flex flex-col gap-6">
        <h1 class="text-4xl leading-tight font-bold tracking-tight sm:text-5xl">
          {{ t('home.title') }}
        </h1>
        <p class="max-w-[60ch] text-xl text-[var(--testo-tenue)]">{{ t('home.lead') }}</p>
        <div class="flex flex-wrap gap-3">
          <BaseButton to="/welcome" variant="primario">{{ t('home.start') }}</BaseButton>
          <BaseButton @click="signIn.enter()">{{ t('home.haveKey') }}</BaseButton>
        </div>
      </div>
      <div class="flex justify-center"><BrandLogo :size="260" :label="t('brand')" /></div>
    </section>

    <section id="features" class="flex flex-col gap-5">
      <h2 class="text-2xl font-bold">{{ t('home.todayTitle') }}</h2>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <BaseCard v-for="f in features" :key="f.key">
          <div class="flex flex-col gap-2">
            <AppIcon :name="f.icon" :size="26" class="text-[var(--link)]" />
            <h3 class="text-lg font-semibold">{{ t(`home.features.${f.key}.title`) }}</h3>
            <p class="text-[var(--testo-tenue)]">{{ t(`home.features.${f.key}.text`) }}</p>
          </div>
        </BaseCard>
      </div>
    </section>

    <section id="soon" class="flex flex-wrap items-start gap-8">
      <h2 class="flex-[1_1_240px] text-2xl font-bold">{{ t('common.comingSoon') }}</h2>
      <ul class="flex-[999_1_480px]">
        <li
          v-for="s in soon"
          :key="s"
          class="flex flex-wrap items-center gap-2 border-t border-[var(--bordo)] py-3.5"
        >
          <BaseSoon />
          {{ t(`home.soon.${s}`) }}
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 40px;
  align-items: center;
}
@media (max-width: 820px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
