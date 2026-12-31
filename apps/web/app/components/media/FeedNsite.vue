<script setup lang="ts">
import { FEED_HEAVY_BYTES, RELAYS_TO_SEARCH } from '~/composables/useNsiteFeed'

/**
 * The podcast's feed as a static file on the key's NIP-5A root site: built by
 * this client from the key's events, served by any NIP-5A gateway. Before
 * publishing it is compared with the feed the site serves now, and blocked
 * when an episode would disappear. See docs/NSITE.md.
 */
const { t } = useI18n()
const identity = useIdentity()
const nsite = useNsiteFeed()
const op3 = useOp3()
const route = useRoute()

const relaysToSearch = ref(RELAYS_TO_SEARCH.join('\n'))
const relayList = computed(() =>
  relaysToSearch.value
    .split(/\s+/)
    .map((r) => r.trim())
    .filter((r) => /^wss?:\/\//.test(r)),
)
const size = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`

// Arriving from a just-published episode (`?prepare=1`): the feed is prepared
// at once, as proposed there.
onMounted(async () => {
  await nsite.load(path.value)
  addressMode.value =
    nsite.cardAddress.value && nsite.cardAddress.value !== url.value ? 'domain' : 'gateway'
  if (nsite.cardAddress.value && addressMode.value === 'domain') {
    ownAddress.value = nsite.cardAddress.value
  }
  if (route.query.prepare && url.value) void nsite.prepare(path.value)
})

/*
 * The address given to the apps: the gateway's, or a domain of the creator's
 * with a reverse proxy in front of the gateway. Saved in the card (tag
 * `feed`): the feed then calls itself by that name.
 */
const addressMode = ref<'gateway' | 'domain'>('gateway')
const ownAddress = ref('')
const chosenAddress = computed(() =>
  addressMode.value === 'gateway' ? (url.value ?? '') : ownAddress.value.trim(),
)
const addressValid = computed(() => /^https:\/\/[^/\s]+\/\S*$/.test(chosenAddress.value))
const addressSaved = computed(
  () => !!nsite.cardAddress.value && nsite.cardAddress.value === chosenAddress.value,
)
const ownHost = computed(() => {
  try {
    return new URL(ownAddress.value.trim()).host
  } catch {
    return 'podcast.example.com'
  }
})

const path = ref('/feed.xml')
const url = computed(() => nsite.url(path.value))
const host = computed(() => {
  try {
    return url.value ? new URL(url.value).host : null
  } catch {
    return null
  }
})
const copied = ref(false)

/*
 * The address is written into the card before the first feed is built, when
 * the card has none yet: the feed then declares it (`atom:link`,
 * `itunes:new-feed-url`) from its very first version, and the choice follows
 * the key to every device. An address already in the card is never replaced
 * here: changing it is the explicit «Save» above.
 */
const salvaPrima = computed(
  () => !nsite.cardAddress.value && addressValid.value && identity.puoFirmare,
)
async function prepara(): Promise<void> {
  if (salvaPrima.value && !(await nsite.saveAddress(path.value, chosenAddress.value))) return
  await nsite.prepare(path.value)
}

async function copy(): Promise<void> {
  if (!url.value) return
  await navigator.clipboard.writeText(url.value)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

const nginx = computed(
  () => `server {
    server_name ${ownHost.value};
    # listen 443 ssl; plus your certificate lines

    location = /feed.xml {
        proxy_pass https://${host.value ?? '<npub>.nsite.run'}${path.value};
        proxy_set_header Host ${host.value ?? '<npub>.nsite.run'};
        proxy_ssl_server_name on;
    }
}`,
)
const caddy = computed(
  () => `${ownHost.value} {
    rewrite /feed.xml ${path.value}
    reverse_proxy https://${host.value ?? '<npub>.nsite.run'} {
        header_up Host {upstream_hostport}
    }
}`,
)
</script>

<template>
  <BaseCard :title="t('feed.title')" :subtitle="t('feed.subtitle')">
    <BaseAlert v-if="!identity.pubkey" tono="info">{{ t('feed.signInFirst') }}</BaseAlert>

    <div v-else class="flex flex-col gap-4">
      <BaseAlert tono="info">{{ t('feed.addressIsThePodcast') }}</BaseAlert>

      <BaseField v-slot="{ id, describedBy }" :label="t('feed.path')" :hint="t('feed.pathHint')">
        <BaseInput :id="id" v-model="path" placeholder="/feed.xml" :described-by="describedBy" />
      </BaseField>

      <div v-if="url" class="flex flex-wrap items-center gap-2">
        <input
          readonly
          :value="url"
          :aria-label="t('feed.addressLabel')"
          class="superficie min-w-0 flex-1 rounded-xl border px-3 py-2 font-mono text-xs"
          @focus="($event.target as HTMLInputElement).select()"
        />
        <BaseButton size="sm" @click="copy">
          {{ copied ? t('feed.copied') : t('feed.copy') }}
        </BaseButton>
        <a :href="url" target="_blank" rel="noopener" class="text-sm text-[var(--link)] underline">
          {{ t('feed.open') }}
        </a>
      </div>
      <BaseAlert v-else tono="avviso">{{ t('feed.noGateway') }}</BaseAlert>

      <p class="text-sm text-[var(--testo-tenue)]">
        {{ op3.enabled.value ? t('feed.op3On') : t('feed.op3Off') }}
        <NuxtLink to="/settings" class="text-[var(--link)] underline">
          {{ t('nav.settings') }}
        </NuxtLink>
      </p>

      <!-- ── The address given to the apps ── -->
      <div class="superficie flex flex-col gap-3 rounded-[var(--raggio)] border p-4">
        <p class="font-semibold">{{ t('feed.address.title') }}</p>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="opt" :class="addressMode === 'gateway' && 'on'">
            <input v-model="addressMode" type="radio" value="gateway" class="mt-1" />
            <span class="flex min-w-0 flex-col gap-1">
              <strong>{{ t('feed.address.gateway') }}</strong>
              <code class="truncate text-xs">{{ url }}</code>
              <span class="text-sm text-[var(--testo-tenue)]">
                {{ t('feed.address.gatewayHint') }}
              </span>
            </span>
          </label>
          <label class="opt" :class="addressMode === 'domain' && 'on'">
            <input v-model="addressMode" type="radio" value="domain" class="mt-1" />
            <span class="flex min-w-0 flex-col gap-1">
              <strong>{{ t('feed.address.domain') }}</strong>
              <code class="truncate text-xs">https://podcast.example.com/feed.xml</code>
              <span class="text-sm text-[var(--testo-tenue)]">
                {{ t('feed.address.domainHint') }}
              </span>
            </span>
          </label>
        </div>
        <template v-if="addressMode === 'domain'">
          <BaseField v-slot="{ id, describedBy }" :label="t('feed.address.yourAddress')">
            <BaseInput
              :id="id"
              v-model="ownAddress"
              placeholder="https://podcast.example.com/feed.xml"
              :described-by="describedBy"
            />
          </BaseField>
          <details>
            <summary class="cursor-pointer text-sm font-medium">
              {{ t('feed.domain.title') }}
            </summary>
            <div class="mt-2 flex flex-col gap-2 text-sm">
              <p>{{ t('feed.domain.explain') }}</p>
              <p>nginx:</p>
              <pre class="superficie overflow-auto rounded-xl border p-3 text-xs">{{ nginx }}</pre>
              <p>Caddy:</p>
              <pre class="superficie overflow-auto rounded-xl border p-3 text-xs">{{ caddy }}</pre>
              <p class="text-xs text-[var(--testo-tenue)]">
                {{ t('feed.domain.proxyNotRedirect') }}
              </p>
            </div>
          </details>
          <p class="text-sm text-[var(--testo-tenue)]">{{ t('feed.address.noCheck') }}</p>
        </template>
        <BaseAlert tono="avviso">{{ t('feed.address.chooseFirst') }}</BaseAlert>
        <div class="flex flex-wrap items-center gap-2">
          <BaseBadge v-if="addressSaved" tono="successo">{{ t('feed.address.saved') }}</BaseBadge>
          <BaseButton
            v-else
            :disabled="!addressValid || !identity.puoFirmare || !!nsite.busy.value"
            :loading="nsite.busy.value === 'publishing'"
            @click="nsite.saveAddress(path, chosenAddress)"
          >
            {{ t('feed.address.save') }}
          </BaseButton>
          <span v-if="nsite.cardAddress.value && !addressSaved" class="text-sm">
            {{ t('feed.address.current', { url: nsite.cardAddress.value }) }}
          </span>
        </div>
      </div>

      <div class="flex flex-wrap gap-2">
        <BaseButton
          variant="primario"
          :loading="nsite.busy.value === 'preparing'"
          :disabled="!url || !!nsite.busy.value"
          @click="prepara"
        >
          {{ t('feed.prepare') }}
        </BaseButton>
        <BaseButton
          v-if="nsite.draft.value && !nsite.draft.value.upToDate"
          variant="primario"
          :loading="nsite.busy.value === 'publishing'"
          :disabled="
            !identity.puoFirmare ||
            !!nsite.busy.value ||
            nsite.draft.value.lost.length > 0 ||
            nsite.draft.value.site === 'unknown' ||
            (nsite.draft.value.site === 'unsure' && !nsite.noSiteConfirmed.value)
          "
          @click="nsite.publish(path)"
        >
          {{ t('feed.publish') }}
        </BaseButton>
        <BaseButton
          :loading="nsite.busy.value === 'checking'"
          :disabled="!!nsite.busy.value"
          @click="nsite.verify(path)"
        >
          {{ t('feed.check') }}
        </BaseButton>
      </div>

      <BaseAlert v-if="nsite.error.value" tono="pericolo">{{ nsite.error.value }}</BaseAlert>

      <template v-if="nsite.draft.value">
        <!-- ── Episodes that would disappear: blocked ── -->
        <BaseAlert v-if="nsite.draft.value.lost.length" tono="pericolo">
          <strong>
            {{ t('feed.lost.title', { n: nsite.draft.value.lost.length }) }}
          </strong>
          <span class="mt-1 block">{{ t('feed.lost.explain') }}</span>
          <ul class="mt-2 list-disc pl-5 text-sm">
            <li v-for="e in nsite.draft.value.lost" :key="e.id ?? e.titolo">
              {{ e.titolo }}
              <span v-if="e.data" class="text-xs">· {{ e.data.toLocaleDateString() }}</span>
            </li>
          </ul>
        </BaseAlert>
        <div
          v-if="nsite.draft.value.lost.length"
          class="superficie flex flex-col gap-3 rounded-[var(--raggio)] border p-4"
        >
          <p class="font-semibold">{{ t('feed.lost.search') }}</p>
          <p class="text-sm text-[var(--testo-tenue)]">{{ t('feed.lost.searchHint') }}</p>
          <BaseField v-slot="{ id, describedBy }" :label="t('feed.lost.relays')">
            <BaseTextarea :id="id" v-model="relaysToSearch" :rows="4" :described-by="describedBy" />
          </BaseField>
          <div>
            <BaseButton
              :loading="nsite.busy.value === 'preparing'"
              :disabled="!relayList.length || !!nsite.busy.value"
              @click="nsite.searchElsewhere(path, relayList)"
            >
              {{ t('feed.lost.searchButton') }}
            </BaseButton>
          </div>
          <hr class="border-[var(--bordo)]" />
          <p class="font-semibold">{{ t('feed.lost.restore') }}</p>
          <p class="text-sm text-[var(--testo-tenue)]">{{ t('feed.lost.restoreHint') }}</p>
          <div>
            <BaseButton
              variant="primario"
              :loading="nsite.busy.value === 'publishing'"
              :disabled="
                !nsite.draft.value.publishedXml || !identity.puoFirmare || !!nsite.busy.value
              "
              @click="nsite.restoreFromPublished(path)"
            >
              {{ t('feed.lost.restoreButton', { n: nsite.draft.value.lost.length }) }}
            </BaseButton>
          </div>
        </div>
        <BaseAlert
          v-if="nsite.recovery.value"
          :tono="nsite.recovery.value.failed.length ? 'avviso' : 'successo'"
        >
          {{
            t('feed.lost.outcome', {
              found: nsite.recovery.value.found,
              restored: nsite.recovery.value.restored,
            })
          }}
          <template v-if="nsite.recovery.value.failed.length">
            {{ t('feed.lost.failed', { list: nsite.recovery.value.failed.join(', ') }) }}
          </template>
        </BaseAlert>

        <!-- ── The site could not be read for sure: publishing might erase it ── -->
        <BaseAlert v-if="nsite.draft.value.site === 'unknown'" tono="pericolo">
          {{ t('feed.site.unknown', { relays: nsite.draft.value.silent.join(', ') }) }}
        </BaseAlert>
        <BaseAlert v-else-if="nsite.draft.value.site === 'unsure'" tono="avviso">
          {{ t('feed.site.unsure', { relays: nsite.draft.value.silent.join(', ') }) }}
          <label class="mt-2 flex items-start gap-2">
            <input v-model="nsite.noSiteConfirmed.value" type="checkbox" class="mt-1" />
            {{ t('feed.site.confirm') }}
          </label>
        </BaseAlert>

        <BaseAlert :tono="nsite.draft.value.upToDate ? 'successo' : 'info'">
          <strong>
            {{ t('feed.summary.episodes', { n: nsite.draft.value.built.episodes.length }) }}
          </strong>
          · {{ size(nsite.draft.value.bytes) }}
          <template v-if="nsite.draft.value.built.skipped">
            · {{ t('feed.summary.skipped', { n: nsite.draft.value.built.skipped }) }}
          </template>
          <template v-if="nsite.draft.value.built.duplicates">
            · {{ t('feed.summary.duplicates', { n: nsite.draft.value.built.duplicates }) }}
          </template>
          <template v-if="nsite.draft.value.op3">· OP3</template>
          <span class="mt-1 block">
            <template v-if="nsite.draft.value.upToDate">{{ t('feed.summary.upToDate') }}</template>
            <template v-else-if="nsite.draft.value.manifest">
              {{ t('feed.summary.siteExists', { path }) }}
            </template>
            <template v-else-if="nsite.draft.value.site === 'none'">
              {{ t('feed.summary.newSite') }}
            </template>
          </span>
          <span class="mt-1 block text-xs">
            podcast:guid {{ nsite.draft.value.built.podcastGuid }} · sha256
            {{ nsite.draft.value.sha256.slice(0, 16) }}…
          </span>
        </BaseAlert>
        <BaseAlert v-if="nsite.draft.value.bytes > FEED_HEAVY_BYTES" tono="avviso">
          {{ t('feed.heavy', { size: size(nsite.draft.value.bytes) }) }}
        </BaseAlert>
        <BaseAlert v-if="nsite.draft.value.unknownLengths" tono="avviso">
          {{ t('feed.unknownLengths', { n: nsite.draft.value.unknownLengths }) }}
        </BaseAlert>
        <BaseAlert v-if="nsite.guidWritten.value" tono="successo">
          {{ t('feed.guidWritten', { guid: nsite.guidWritten.value }) }}
        </BaseAlert>
        <details>
          <summary class="cursor-pointer text-sm">{{ t('feed.showXml') }}</summary>
          <pre class="superficie mt-2 max-h-96 overflow-auto rounded-xl border p-3 text-xs">{{
            nsite.draft.value.built.xml
          }}</pre>
        </details>
      </template>

      <p v-if="nsite.uploadedTo.value.length" class="text-xs text-[var(--testo-tenue)]">
        {{
          t('feed.uploadedTo', {
            servers: nsite.uploadedTo.value.join(', '),
            relays: nsite.destinations.value.join(', '),
          })
        }}
      </p>
      <PublishProgress :invio="nsite.publisher" />
      <PublishResult v-if="nsite.publisher.esito.value" :esito="nsite.publisher.esito.value" />

      <template v-if="nsite.check.value">
        <BaseAlert :tono="nsite.check.value.servers.some((s) => s.ok) ? 'successo' : 'pericolo'">
          {{
            t('feed.checked', {
              when: new Date(nsite.check.value.manifest.created_at * 1000).toLocaleString(),
              path,
              hash: nsite.check.value.sha256.slice(0, 16),
            })
          }}
          <ul class="mt-1 list-disc pl-5 text-xs">
            <li v-for="s in nsite.check.value.servers" :key="s.server">
              {{ s.ok ? '✓' : '✗' }} {{ s.server }} — {{ s.detail }}
            </li>
          </ul>
        </BaseAlert>
        <template v-if="nsite.check.value.summary">
          <p class="text-sm">
            <strong>{{ nsite.check.value.summary.titolo }}</strong>
            — {{ t('feed.summary.episodes', { n: nsite.check.value.summary.episodi.length }) }}
          </p>
          <ul
            v-if="nsite.check.value.summary.problemi.length"
            class="list-inside list-disc text-sm"
          >
            <li v-for="(p, i) in nsite.check.value.summary.problemi" :key="i">{{ p }}</li>
          </ul>
        </template>
        <p class="text-xs text-[var(--testo-tenue)]">{{ t('feed.cache') }}</p>
      </template>
    </div>
  </BaseCard>
</template>

<style scoped>
.opt {
  display: flex;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--bordo);
  border-radius: var(--raggio);
  background: var(--superficie);
  cursor: pointer;
}
.opt.on {
  border-color: var(--accento-forte);
  box-shadow: 0 0 0 2px var(--accento-tenue);
}
</style>
