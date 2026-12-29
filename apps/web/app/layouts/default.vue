<script setup lang="ts">
import { toNpub } from '@nmc/nostr-core'

import type { IdentitaSalvata } from '~/stores/identity'
import type { IconName } from '~/utils/icons'
import { useProfiloProprio } from '~/stores/profiloProprio'
import { useSincronizzazione } from '~/stores/sincronizzazione'

const identita = useIdentity()
const profilo = useProfiloProprio()
// Started here because the layout is on every page: the key's relay and
// Blossom lists are read as soon as an identity is active, wherever it happens.
useSincronizzazione()

// The identity's state lives in localStorage: it must be read in the browser alone.
onMounted(() => identita.ripristina())

const { t } = useI18n()
const signIn = useSignIn()
const unlock = useUnlock()
const mode = useNavMode()

interface Item {
  to: string
  icon: IconName
  label: string
  soon?: boolean
}
const groups = computed<{ title?: string; items: Item[] }[]>(() => [
  {
    title: t('nav.content'),
    items: [
      { to: '/all-posts', icon: 'grid', label: t('nav.allPosts') },
      { to: '/short-posts', icon: 'note', label: t('nav.shortPosts') },
      { to: '/long-articles', icon: 'article', label: t('nav.longArticles') },
      { to: '/calendar-events', icon: 'cal', label: t('nav.calendarEvents') },
      { to: '/media', icon: 'media', label: t('nav.media') },
    ],
  },
  {
    items: [
      { to: '/podcast', icon: 'mic', label: t('nav.podcast') },
      { to: '/profile', icon: 'user', label: t('nav.profile') },
    ],
  },
  {
    title: t('nav.tools'),
    items: [
      { to: '/tools/signatures', icon: 'key', label: t('nav.signatures'), soon: true },
      { to: '/tools/diagnostics', icon: 'tool', label: t('nav.diagnostics') },
    ],
  },
  { items: [{ to: '/settings', icon: 'gear', label: t('nav.settings') }] },
])

const route = useRoute()
const active = (to: string): boolean => route.path === to || route.path.startsWith(`${to}/`)

/*
 * Open or compact. Tablet and desktop remember their own choice, and it
 * survives navigation and reloads; the phone's dropdown closes on every page.
 */
const tabletOpen = useState('nav-tablet-open', () => false)
const desktopOpen = useState('nav-desktop-open', () => true)
const phoneOpen = ref(false)
onMounted(() => {
  tabletOpen.value = localStorage.getItem('nostrpad:nav-tablet') === 'open'
  desktopOpen.value = localStorage.getItem('nostrpad:nav-desktop') !== 'compact'
})
const open = computed(() =>
  mode.value === 'phone'
    ? phoneOpen.value
    : mode.value === 'tablet'
      ? tabletOpen.value
      : desktopOpen.value,
)
function toggle(): void {
  if (mode.value === 'phone') phoneOpen.value = !phoneOpen.value
  else if (mode.value === 'tablet') {
    tabletOpen.value = !tabletOpen.value
    localStorage.setItem('nostrpad:nav-tablet', tabletOpen.value ? 'open' : 'compact')
  } else {
    desktopOpen.value = !desktopOpen.value
    localStorage.setItem('nostrpad:nav-desktop', desktopOpen.value ? 'open' : 'compact')
  }
}
watch(
  () => route.path,
  () => (phoneOpen.value = false),
)

/**
 * Switching between the identities saved in this browser.
 *
 * A local key arrives locked: the switch lands on the settings, where its
 * password is asked, instead of leaving a «read only» that is not true.
 */
const erroreCambio = ref<string | null>(null)
// The other identities show the name their profile had when last used here.
const nomeIdentita = (s: IdentitaSalvata): string =>
  profilo.nomeDi(s) ?? `${toNpub(s.pubkey).slice(0, 12)}…`

async function cambia(ev: Event): Promise<void> {
  const select = ev.target as HTMLSelectElement
  const scelta = select.value
  erroreCambio.value = null
  try {
    await identita.cambiaIdentita(scelta)
    // A local key arrives locked: its password is asked here, not on another page.
    if (identita.bloccata) void unlock.ask()
  } catch (e) {
    erroreCambio.value = e instanceof Error ? e.message : String(e)
    select.value = identita.pubkey ?? ''
  }
}
</script>

<template>
  <div class="app">
    <!-- A direct skip to the content: the first thing whoever navigates by keyboard meets -->
    <a href="#contenuto" class="skip superficie">{{ t('common.skipToContent') }}</a>

    <header class="top">
      <div class="row">
        <button
          v-if="mode === 'phone'"
          type="button"
          class="iconbtn"
          :aria-expanded="phoneOpen"
          aria-controls="menu-principale"
          :aria-label="phoneOpen ? t('nav.close') : t('nav.open')"
          @click="toggle"
        >
          <MenuBurger :open="phoneOpen" />
        </button>
        <NuxtLink to="/all-posts" class="brand">
          <BrandLogo :size="30" />
          {{ t('brand') }}
        </NuxtLink>
      </div>

      <div class="row">
        <HeaderPrefs />
        <ClientOnly>
          <template v-if="identita.autenticato">
            <button
              v-if="identita.bloccata"
              type="button"
              class="locked"
              :title="t('unlock.title')"
              @click="unlock.ask()"
            >
              <AppIcon name="lock" :size="14" />
              {{ t('header.locked') }}
            </button>
            <BaseBadge v-else :tono="identita.puoFirmare ? 'successo' : 'avviso'">
              {{ identita.puoFirmare ? t('header.canPublish') : t('header.readOnly') }}
            </BaseBadge>
            <!--
              The profile's name, when there is one; the npub stays in the
              title, and as the text when the profile has no name — an
              identity without a kind 0 is an identity all the same.
            -->
            <NuxtLink
              v-if="identita.salvate.length <= 1"
              to="/profile"
              class="who"
              :title="identita.npub ?? undefined"
            >
              <template v-if="profilo.nomeAttivo">{{ profilo.nomeAttivo }}</template>
              <code v-else>{{ identita.npub?.slice(0, 12) }}…</code>
            </NuxtLink>
            <select
              v-if="identita.salvate.length > 1"
              :aria-label="t('header.switchIdentity')"
              :title="t('header.switchIdentity')"
              class="who superficie"
              :value="identita.pubkey ?? ''"
              @change="cambia"
            >
              <option v-for="s in identita.salvate" :key="s.pubkey" :value="s.pubkey">
                {{ nomeIdentita(s) }}
              </option>
            </select>
            <span v-if="erroreCambio" role="alert" class="text-[var(--pericolo)]">
              {{ erroreCambio }}
            </span>
          </template>
          <BaseButton v-else size="sm" variant="primario" @click="signIn.show()">
            {{ t('common.signIn') }}
          </BaseButton>
        </ClientOnly>
      </div>
    </header>

    <div class="shell" :class="[`nav-${mode}`, { 'nav-side': mode !== 'phone', 'is-open': open }]">
      <div v-if="mode !== 'phone' || phoneOpen" class="navwrap">
        <nav id="menu-principale" class="nav" :aria-label="t('nav.main')">
          <button
            v-if="mode !== 'phone'"
            type="button"
            class="navtog"
            :aria-expanded="open"
            :aria-label="open ? t('nav.collapse') : t('nav.expand')"
            :title="open ? t('nav.collapse') : t('nav.expand')"
            @click="toggle"
          >
            <MenuBurger :open="open" :locked="mode === 'tablet'" />
          </button>
          <template v-for="(g, gi) in groups" :key="gi">
            <p v-if="g.title" class="group">{{ g.title }}</p>
            <hr v-else />
            <NuxtLink
              v-for="it in g.items"
              :key="it.to"
              :to="it.to"
              :class="{ on: active(it.to) }"
              :aria-current="active(it.to) ? 'page' : undefined"
              :title="it.label"
            >
              <AppIcon :name="it.icon" />
              <span class="lbl">
                {{ it.label }}
                <span v-if="it.soon" class="soon">{{ t('common.soon') }}</span>
              </span>
            </NuxtLink>
          </template>
        </nav>
      </div>

      <main id="contenuto" class="main">
        <slot />
        <AppVersione />
      </main>
    </div>
    <AuthSignInDialog />
    <AuthUnlockDialog />
    <p
      v-if="identita.inAttesaFirmatario"
      class="attesa-firmatario"
      role="status"
      aria-live="polite"
    >
      {{ t('identity.remoteWaiting') }}
    </p>
  </div>
</template>

<style scoped>
/* The page is waiting for the phone or the bunker, not for the network. */
.attesa-firmatario {
  position: fixed;
  left: 50%;
  bottom: 16px;
  z-index: 60;
  transform: translateX(-50%);
  max-width: min(560px, calc(100vw - 24px));
  padding: 10px 16px;
  border: 1px solid var(--accento-forte);
  border-radius: 12px;
  background: var(--accento-tenue);
  color: var(--accento-testo);
  font-size: 14px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
}
.app {
  max-width: 1360px;
  margin: 0 auto;
  padding: 0 max(2vw, 12px) 64px;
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
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 4px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font: 700 21px var(--font-display);
  letter-spacing: -0.01em;
  color: var(--testo);
  text-decoration: none;
}
.iconbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border-radius: 999px;
  border: 1px solid var(--bordo);
  background: var(--superficie);
  color: var(--testo-tenue);
  cursor: pointer;
}
.locked {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border: 0;
  border-radius: 999px;
  background: var(--avviso-tenue);
  color: var(--avviso);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.who {
  max-width: 10rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--testo-tenue);
  border-radius: 8px;
}

.shell {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  align-items: flex-start;
}
.navwrap {
  flex: none;
  width: 250px;
  position: sticky;
  top: 12px;
  z-index: 15;
}
.nav {
  position: relative;
  width: 250px;
  background: var(--superficie);
  border: 1px solid var(--bordo);
  border-radius: var(--raggio);
  box-shadow: var(--ombra);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nav .group {
  margin: 12px 12px 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--testo-tenue);
  white-space: nowrap;
}
.nav hr {
  border: 0;
  border-top: 1px solid var(--bordo);
  margin: 8px 4px;
}
.nav a,
.navtog {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 999px;
  text-decoration: none;
  color: var(--testo-tenue);
  font: 500 15px var(--font-sans);
  white-space: nowrap;
  overflow: hidden;
  background: transparent;
  border: 0;
  cursor: pointer;
  text-align: left;
}
.nav a:hover {
  background: var(--sfondo-alt);
}
.nav a.on {
  background: var(--accento-tenue);
  color: var(--testo);
  font-weight: 600;
}
.nav a.on :deep(svg) {
  color: var(--link);
}
.soon {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--avviso-tenue);
  color: var(--avviso);
  margin-left: 4px;
}
.main {
  flex: 999 1 600px;
  min-width: 0;
  padding-top: 4px;
}

/* Tablet and desktop: always visible, inside the layout; the burger widens it and the page shrinks. */
.nav-side {
  flex-wrap: nowrap;
}
.nav-side .main {
  flex: 1 1 0;
}
.nav-side .navwrap,
.nav-side .nav {
  width: 70px;
  transition: width 0.28s cubic-bezier(0.4, 0, 0.2, 1);
}
.nav-side.is-open .navwrap,
.nav-side.is-open .nav {
  width: 250px;
}
.nav-side .nav .lbl,
.nav-side .nav .group {
  opacity: 0;
  transition: opacity 0.18s;
}
.nav-side.is-open .nav .lbl,
.nav-side.is-open .nav .group {
  opacity: 1;
  transition: opacity 0.2s 0.1s;
}

/* Desktop, compact: hovering an item shows that item whole, without widening the menu. */
.nav-desktop:not(.is-open) .nav a {
  overflow: visible;
  position: relative;
}
.nav-desktop:not(.is-open) .nav a .lbl {
  position: absolute;
  left: 0;
  top: 0;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 16px 0 44px;
  border-radius: 999px;
  background: var(--superficie);
  box-shadow: var(--ombra);
  border: 1px solid var(--bordo);
  white-space: nowrap;
  pointer-events: none;
  z-index: -1;
  visibility: hidden;
  color: var(--testo);
}
.nav-desktop:not(.is-open) .nav a:hover,
.nav-desktop:not(.is-open) .nav a:focus-visible {
  z-index: 5;
}
.nav-desktop:not(.is-open) .nav a:hover .lbl,
.nav-desktop:not(.is-open) .nav a:focus-visible .lbl {
  visibility: visible;
  opacity: 1;
}
.nav-desktop:not(.is-open) .nav a.on .lbl {
  background: var(--accento-tenue);
}
.nav-desktop:not(.is-open) .nav a :deep(svg) {
  position: relative;
  z-index: 1;
}

/* Phone: a dropdown under the header that pushes the page down. */
.nav-phone .navwrap,
.nav-phone .nav {
  width: 100%;
  position: static;
}

@media (prefers-reduced-motion: reduce) {
  .nav-side .navwrap,
  .nav-side .nav,
  .nav-side .nav .lbl {
    transition: none;
  }
}
</style>
