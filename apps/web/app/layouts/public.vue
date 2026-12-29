<script setup lang="ts">
/**
 * The pages for whoever has not signed in yet — the public home and the
 * welcome guide: the brand, language and theme, no menu.
 */
const { t } = useI18n()
const identita = useIdentity()
onMounted(() => identita.ripristina())
const signIn = useSignIn()
const route = useRoute()
</script>

<template>
  <div class="pub">
    <a href="#contenuto" class="skip superficie">{{ t('common.skipToContent') }}</a>
    <header class="top">
      <NuxtLink to="/" class="brand">
        <BrandLogo :size="32" />
        {{ t('brand') }}
      </NuxtLink>
      <div class="row">
        <HeaderPrefs />
        <BaseButton v-if="route.path === '/'" size="sm" variant="primario" @click="signIn.enter()">
          {{ t('common.signIn') }}
        </BaseButton>
      </div>
    </header>
    <main id="contenuto" class="flex flex-col gap-14">
      <slot />
    </main>
    <AppVersione />
    <AuthSignInDialog />
    <AuthUnlockDialog />
  </div>
</template>

<style scoped>
.pub {
  max-width: 1120px;
  margin: 0 auto;
  padding: 0 max(4vw, 16px) 64px;
}
.skip {
  position: absolute;
  left: -9999px;
  border-radius: 8px;
  border-width: 1px;
  padding: 8px 12px;
}
.skip:focus {
  left: 12px;
  top: 12px;
  z-index: 50;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 20px 0 28px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font: 700 23px var(--font-display);
  letter-spacing: -0.01em;
  color: var(--testo);
  text-decoration: none;
}
</style>
