import tailwindcss from '@tailwindcss/vite'

import { punteggiaturaAttaccata } from './compiler/punteggiatura'
import { versioneApp } from './compiler/versione'

/*
 * The publication's base path.
 *
 * On GitHub Pages the site lives in a subfolder, and it is needed here
 * already — not at runtime — because the icon has to be in the **generated**
 * HTML: the browser asks for the favicon before the JavaScript starts, and a
 * `useHead` would arrive too late, leaving a 404 on every load.
 */
const base = process.env.NUXT_APP_BASE_URL ?? '/'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-08-24',
  devtools: { enabled: true },

  app: {
    /*
     * The built files' folder, renamed from the default `_nuxt`.
     *
     * On 2026-12-13 GitHub Pages served part of a deployment as empty files —
     * 200, zero bytes — and republishing the same files changed nothing: the
     * new deployment never replaced the broken one. New addresses force a
     * real upload, and leave behind the empty copies that the CDN and the
     * browsers keep for ten minutes.
     */
    buildAssetsDir: '/_app/',
    head: {
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: `${base}favicon.svg`.replace(/\/{2,}/g, '/') },
      ],
    },
  },

  /*
   * What is running: version, commit and source repository, fixed when the app
   * is built (see compiler/versione.ts) and shown at the foot of every page.
   * In the app config, not the runtime one: an environment variable must not
   * be able to say that a copy is something it is not.
   */
  appConfig: {
    versione: versioneApp(),
  },

  modules: ['@pinia/nuxt'],

  css: ['~/assets/css/main.css'],

  vue: {
    // Prettier breaks lines around inline elements, and Vue turns each break
    // into a space before the punctuation that follows: see compiler/punteggiatura.ts.
    compilerOptions: { nodeTransforms: [punteggiaturaAttaccata] },
  },

  vite: {
    // Tailwind 4 integrates with the Vite plugin, not with @nuxtjs/tailwindcss:
    // that module still supports 3.4 alone. The theme's configuration lives in
    // CSS, in assets/css/main.css, through @theme.
    plugins: [tailwindcss()],
  },

  typescript: {
    typeCheck: false, // demandato a `pnpm typecheck`, non al dev server
    strict: true,
  },

  /**
   * A security rule (section 4 of the plan): SSR covers public data alone.
   * The personal feed, the DMs and the settings stay client-only, because the
   * SSR payload is serialised inside the HTML and must never contain identity
   * material.
   */
  routeRules: {
    '/': { ssr: false },
    '/messages/**': { ssr: false },
    // Every private page reads identities, keys or relays: never in SSR, where
    // the state would end up serialised in the HTML payload. Both forms are
    // needed: `/**` does not cover the route with no segments.
    '/welcome': { ssr: false },
    '/all-posts': { ssr: false },
    '/short-posts': { ssr: false },
    '/long-articles': { ssr: false },
    '/long-articles/**': { ssr: false },
    '/calendar-events': { ssr: false },
    '/calendar-events/**': { ssr: false },
    '/media': { ssr: false },
    '/media/**': { ssr: false },
    '/podcast': { ssr: false },
    '/podcast/**': { ssr: false },
    '/profile': { ssr: false },
    '/tools/**': { ssr: false },
    '/settings': { ssr: false },
    '/settings/**': { ssr: false },
    // The old Italian addresses only redirect, in the browser.
    '/scrivi': { ssr: false },
    '/articoli': { ssr: false },
    '/articoli/**': { ssr: false },
    '/calendario': { ssr: false },
    '/calendario/**': { ssr: false },
    '/audio': { ssr: false },
    '/profilo': { ssr: false },
    '/firme': { ssr: false },
    '/diagnostica': { ssr: false },
    '/impostazioni': { ssr: false },
    /*
     * The public routes: SSR on, for the Open Graph previews.
     *
     * On a static host — GitHub Pages — SSR does not exist and these rules
     * have no effect: link previews require a Node host. The static build is
     * complete all the same, because everything else is client-only already by
     * a security choice.
     */
    '/a/**': { ssr: true },
    '/e/**': { ssr: true },
    '/p/**': { ssr: true },
  },

  runtimeConfig: {
    public: {
      /*
       * Populated from the NUXT_PUBLIC_* variables — see .env.example.
       *
       * The values here are **first-run defaults on public endpoints**, not
       * design choices: they are there to get the client started without a
       * `.env`, which is the case of whoever tries it freshly cloned and of a
       * published static build. They all stay replaceable from the settings.
       *
       * The relay for the drafts stays **deliberately empty**: a public
       * default there would mean sending the drafts of whoever has configured
       * nothing to somebody else's relay.
       */
      defaultReadRelays: 'wss://relay.damus.io,wss://nos.lol,wss://relay.primal.net',
      defaultWriteRelays: 'wss://nos.lol,wss://relay.primal.net',
      indexerRelays: 'wss://purplepag.es,wss://user.kindpag.es',
      draftRelay: '',
      defaultBlossomServers: 'https://blossom.yakihonne.com,https://nostr.download',
      siteUrl: 'http://localhost:3000',
      njumpUrl: 'https://njump.me',

      /*
       * The processing service (the Audio section).
       *
       * The archive and the audio processing are domains of the same
       * microservice. **No address here**: it belongs to whoever installs the
       * app, who sets it when building (`NUXT_PUBLIC_MEDIA_MANAGER_URL`); the
       * repository does not point to anyone's service, and the settings never
       * show it — the user only enters their key. Without it the app works,
       * and does by hand what the service would do.
       *
       * The key stays **deliberately empty**: it is a credential, and the
       * `public` values end up in the bundle served to the browser. Whoever
       * develops puts it in their own `.env`; a public build, which does not
       * have that `.env`, starts without a key and says so in the settings.
       */
      mediaManagerUrl: '',
      mediaManagerApiKey: '',

      /*
       * The feed's stable address on a domain NostrPad manages: the CNAME mode and
       * the managed subdomains. Both wait for the NostrPad domain, so they are off:
       * the interface shows them as «coming soon» and lets them be tried in a
       * simulation that calls nothing, signs nothing and saves nothing. The
       * operator turns them on after buying the domain — and even then they
       * work only if the service declares them in its capabilities.
       */
      feedDominiGestiti: false,
      /** Where the managed subdomains live: `<name>.<suffix>`. A placeholder until the NostrPad domain. */
      feedSubdomainSuffix: 'duckdns.org',

      /*
       * The feed as a static file on the key's NIP-5A root site (nsite).
       *
       * The gateway is only where the feed is *read* from: any NIP-5A gateway
       * serves the same signed bytes, so it can be swapped without republishing.
       * Its URL, however, is what podcast apps subscribe to — see docs/NSITE.md
       * before handing it out. The relay is the gateway's own: the manifest is
       * sent there too, so the gateway finds it without searching the outbox.
       * Empty relay = only the write relays.
       *
       * The defaults are NostrPad's own, which serve only the keys admitted
       * there; an open gateway such as nsite.run serves any key.
       */
      nsiteGateway: 'https://nostrpad.app',
      nsiteRelay: 'wss://relay.nostrpad.app',

      /*
       * Where a remote signer (NIP-46: Amber, a bunker) answers the QR code.
       * The relays travel inside the `nostrconnect://` address, so any relay
       * both sides can reach will do. Three general relays rather than a
       * dedicated one: relay.nsec.app went down, and with it half the meetings.
       */
      nip46Relays: 'wss://nos.lol,wss://relay.damus.io,wss://relay.primal.net',
    },
  },
})
