<script setup lang="ts">
import { linkEventoEsterno, toNpub, type PiattaformaClient } from '@nmc/nostr-core'

import type { IdentitaSalvata } from '~/stores/identity'
import { campiEndpoint, useConfigurazione, type CampoEndpoint } from '~/stores/configurazione'
import { useMediaManager } from '~/stores/mediamanager'
import { useProfiloProprio } from '~/stores/profiloProprio'
import { useSincronizzazione, type QualeLista } from '~/stores/sincronizzazione'

const { t } = useI18n()
useHead({ title: () => `${t('nav.settings')} · ${t('brand')}` })

const identita = useIdentity()
const profiloProprio = useProfiloProprio()
const configSafe = useClientConfigSafe()
const config = computed(() => configSafe.value)
const configurazione = useConfigurazione()
const { theme, setTheme } = useTheme()
const op3 = useOp3()

/*
 * The external service: its address is the installation's and stays as it
 * is; the user can only give it their key. The key lives in this browser
 * (see stores/mediamanager.ts) and an empty field never erases it by mistake.
 */
const servizio = useMediaManager()
const chiaveServizio = ref('')
const chiaveSalvata = ref(false)
function salvaChiaveServizio(): void {
  servizio.applica({ baseUrl: '', apiKey: chiaveServizio.value })
  chiaveServizio.value = ''
  chiaveSalvata.value = true
  void servizio.verifica()
}
function togliChiaveServizio(): void {
  servizio.ripristina()
  chiaveSalvata.value = false
}

// ── Endpoints ──────────────────────────────────────────────────────────────
/**
 * An editable copy of the endpoints.
 *
 * A draft is edited and not the store directly: changing the relays character
 * by character goes through invalid intermediate states (`wss://u`), and
 * applying them as they come would have the client publish to half-written
 * addresses.
 */
const bozzaEndpoint = reactive(
  Object.fromEntries(
    campiEndpoint.map((c) => [c.chiave, configurazione.valoreDi(c.chiave)]),
  ) as Record<CampoEndpoint['chiave'], string>,
)
const erroreEndpoint = ref<string | null>(null)
const salvato = ref(false)

/*
 * The relays and the Blossom servers are also the key's public lists (see
 * `stores/sincronizzazione.ts`): a change made here is noted, so that the
 * published list does not take it back at the next login, and a published list
 * taken at login shows up in the draft without a reload.
 */
const sincronia = useSincronizzazione()
const CAMPI_LISTA: Record<QualeLista, CampoEndpoint['chiave'][]> = {
  relay: ['NUXT_PUBLIC_DEFAULT_READ_RELAYS', 'NUXT_PUBLIC_DEFAULT_WRITE_RELAYS'],
  blossom: ['NUXT_PUBLIC_DEFAULT_BLOSSOM_SERVERS'],
}
const valoriEndpoint = () => campiEndpoint.map((c) => configurazione.valoreDi(c.chiave))
function conModificheNotate(cambia: () => boolean): void {
  const prima = Object.fromEntries(
    campiEndpoint.map((c) => [c.chiave, configurazione.valoreDi(c.chiave)]),
  )
  if (!cambia()) return
  const cambiate = (Object.keys(CAMPI_LISTA) as QualeLista[]).filter((q) =>
    CAMPI_LISTA[q].some((k) => prima[k] !== configurazione.valoreDi(k)),
  )
  sincronia.segnaModifica(cambiate)
}
watch(valoriEndpoint, (valori) => {
  campiEndpoint.forEach((c, i) => (bozzaEndpoint[c.chiave] = valori[i] ?? ''))
})

function salvaEndpoint(): void {
  salvato.value = false
  conModificheNotate(() => {
    const esito = configurazione.applica({ ...bozzaEndpoint })
    if (esito.ok) {
      erroreEndpoint.value = null
      salvato.value = true
    } else {
      erroreEndpoint.value = esito.errore
    }
    return esito.ok
  })
}
function tornaAiDefault(): void {
  conModificheNotate(() => {
    configurazione.ripristinaDefault()
    return true
  })
  for (const c of campiEndpoint) bozzaEndpoint[c.chiave] = configurazione.valoreDi(c.chiave)
  erroreEndpoint.value = null
  salvato.value = true
}

// ── Publishing strategy ────────────────────────────────────────────────────
const strategie = ['sequenziale', 'tutti'] as const

// ── External reading clients ───────────────────────────────────────────────
const { piattaforma } = useDispositivo()
const piattaforme: PiattaformaClient[] = ['desktop', 'app']
/** A fake event, only to show what shape the link takes. */
const eventoDiEsempio = {
  id: 'ff'.repeat(32),
  pubkey: 'ab'.repeat(32),
  created_at: 1_800_000_000,
  kind: 1,
  tags: [],
  content: '',
  sig: '00'.repeat(64),
}
function anteprimaLink(p: PiattaformaClient): string {
  try {
    return linkEventoEsterno(
      configurazione.visualizzatorePer(p),
      eventoDiEsempio,
      config.value.valore?.writeRelays ?? [],
    )
  } catch {
    return t('settings.clients.invalidTemplate')
  }
}
const nuovoNome = ref('')
const nuovoTemplate = ref('')
const erroreVisualizzatore = ref<string | null>(null)
function aggiungiVisualizzatore(): void {
  const esito = configurazione.aggiungiVisualizzatore(nuovoNome.value, nuovoTemplate.value)
  if (esito.ok) {
    erroreVisualizzatore.value = null
    nuovoNome.value = ''
    nuovoTemplate.value = ''
  } else {
    erroreVisualizzatore.value = esito.errore
  }
}

// ── Identity ───────────────────────────────────────────────────────────────
const passwordSblocco = ref('')
const errore = ref<string | null>(null)
function sblocca(): void {
  errore.value = null
  try {
    identita.sblocca(passwordSblocco.value)
    passwordSblocco.value = ''
  } catch (e) {
    errore.value = e instanceof Error ? e.message : String(e)
  }
}
function esci(): void {
  identita.esci()
  passwordSblocco.value = ''
  errore.value = null
}

/** Logging in to one more identity, keeping the active one among the saved. */
const aggiungendo = ref(false)
watch(
  () => identita.pubkey,
  () => {
    aggiungendo.value = false
  },
)
const erroreSalvate = ref<string | null>(null)
async function usa(pubkey: string): Promise<void> {
  erroreSalvate.value = null
  try {
    await identita.cambiaIdentita(pubkey)
  } catch (e) {
    erroreSalvate.value = e instanceof Error ? e.message : String(e)
  }
}
function dimentica(s: IdentitaSalvata): void {
  const avviso =
    s.modo === 'locale' ? t('settings.identity.forgetLocal') : t('settings.identity.forgetOther')
  if (window.confirm(avviso)) identita.dimentica(s.pubkey)
}
const nomeSalvata = (s: IdentitaSalvata): string =>
  profiloProprio.nomeDi(s) ?? `${toNpub(s.pubkey).slice(0, 16)}…`
const etichettaModo = (modo: string | null): string =>
  modo ? t(`settings.identity.modes.${modo}`) : ''
</script>

<template>
  <div class="flex flex-col gap-6">
    <h1 class="text-3xl font-bold tracking-tight">{{ t('nav.settings') }}</h1>

    <ClientOnly>
      <!-- ─────────── Language and theme ─────────── -->
      <BaseCard :title="t('settings.prefs.title')">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <HeaderPrefs />
            <BaseSelect
              :model-value="theme"
              :options="[
                { value: 'system', label: t('settings.prefs.system') },
                { value: 'light', label: t('settings.prefs.light') },
                { value: 'dark', label: t('settings.prefs.dark') },
              ]"
              class="max-w-56"
              :aria-label="t('header.switchTheme')"
              @update:model-value="setTheme($event as 'system' | 'light' | 'dark')"
            />
          </div>
          <p class="text-sm text-[var(--testo-tenue)]">{{ t('settings.prefs.hint') }}</p>
        </div>
      </BaseCard>

      <!-- ─────────── An identity already active ─────────── -->
      <BaseCard v-if="identita.autenticato" :title="t('settings.identity.title')">
        <div class="flex flex-col gap-4">
          <dl class="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
            <dt class="text-[var(--testo-tenue)]">{{ t('settings.identity.mode') }}</dt>
            <dd>{{ etichettaModo(identita.modo) }}</dd>
            <dt class="text-[var(--testo-tenue)]">{{ t('signIn.publicKey') }}</dt>
            <dd class="font-mono text-xs break-all">{{ identita.npub }}</dd>
          </dl>

          <BaseAlert v-if="identita.motivoNonFirmabile" tono="avviso">
            {{ identita.motivoNonFirmabile }}
          </BaseAlert>
          <BaseAlert v-else-if="!identita.bloccata" tono="successo">
            {{ t('settings.identity.canPublish') }}
          </BaseAlert>

          <!-- A saved but locked key: the password is needed to sign -->
          <form
            v-if="identita.modo === 'locale' && !identita.sbloccato"
            class="flex flex-col gap-3"
            @submit.prevent="sblocca"
          >
            <BaseField v-slot="{ id, describedBy }" :label="t('settings.identity.keyPassword')">
              <BaseInput
                :id="id"
                v-model="passwordSblocco"
                type="password"
                autocomplete="current-password"
                :described-by="describedBy"
              />
            </BaseField>
            <BaseButton type="submit" variant="primario" class="w-fit">
              {{ t('settings.identity.unlock') }}
            </BaseButton>
          </form>
          <BaseAlert v-if="errore" tono="pericolo">{{ errore }}</BaseAlert>

          <div class="flex flex-wrap gap-2">
            <BaseButton
              v-if="identita.modo === 'locale' && identita.sbloccato"
              size="sm"
              @click="identita.blocca()"
            >
              {{ t('settings.identity.lock') }}
            </BaseButton>
            <BaseButton v-if="!aggiungendo" size="sm" @click="aggiungendo = true">
              {{ t('settings.identity.add') }}
            </BaseButton>
            <BaseButton size="sm" variant="pericolo" @click="esci">
              {{ t('settings.identity.signOut') }}
            </BaseButton>
          </div>

          <!-- The other identities kept in this browser -->
          <div v-if="identita.salvate.length > 1" class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold">{{ t('settings.identity.saved') }}</h3>
            <ul class="flex flex-col gap-2">
              <li
                v-for="s in identita.salvate"
                :key="s.pubkey"
                class="superficie flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2 text-sm"
              >
                <span class="min-w-0 flex-1 truncate" :title="toNpub(s.pubkey)">
                  {{ nomeSalvata(s) }}
                </span>
                <span class="text-xs text-[var(--testo-tenue)]">{{ etichettaModo(s.modo) }}</span>
                <BaseBadge v-if="s.pubkey === identita.pubkey" tono="accento">
                  {{ t('settings.identity.inUse') }}
                </BaseBadge>
                <BaseButton v-else size="sm" @click="usa(s.pubkey)">
                  {{ t('settings.identity.use') }}
                </BaseButton>
                <BaseButton
                  v-if="s.pubkey !== identita.pubkey"
                  size="sm"
                  variant="fantasma"
                  @click="dimentica(s)"
                >
                  {{ t('settings.identity.forget') }}
                </BaseButton>
              </li>
            </ul>
            <BaseAlert v-if="erroreSalvate" tono="pericolo">{{ erroreSalvate }}</BaseAlert>
            <p class="text-xs text-[var(--testo-tenue)]">{{ t('settings.identity.oneAtATime') }}</p>
          </div>

          <p v-if="identita.modo === 'locale'" class="text-xs text-[var(--testo-tenue)]">
            {{ t('settings.identity.signOutLocal') }}
          </p>
        </div>
      </BaseCard>

      <!-- ─────────── Signing in, or adding one more identity ─────────── -->
      <BaseCard
        v-if="!identita.autenticato || aggiungendo"
        :title="aggiungendo ? t('settings.identity.add') : t('signIn.title')"
      >
        <div class="flex flex-col gap-4">
          <AuthSignInMethods />
          <p class="text-sm text-[var(--testo-tenue)]">
            {{ t('signIn.noKey') }}
            <NuxtLink to="/welcome" class="text-[var(--link)] underline">
              {{ t('signIn.createOne') }}
            </NuxtLink>
          </p>
        </div>
      </BaseCard>

      <!-- ─────────── The key's public lists ─────────── -->
      <ListePubblicate v-if="identita.autenticato" />

      <!-- ─────────── Publishing strategy and reading clients ─────────── -->
      <div class="grid gap-6 lg:grid-cols-2">
        <BaseCard :title="t('settings.strategy.title')" :subtitle="t('settings.strategy.sub')">
          <div class="flex flex-col gap-3">
            <label
              v-for="s in strategie"
              :key="s"
              class="superficie flex cursor-pointer gap-3 rounded-2xl border-[1.5px] p-3"
              :class="
                configurazione.strategia === s
                  ? 'border-[var(--accento)] bg-[var(--accento-tenue)]'
                  : ''
              "
            >
              <input
                type="radio"
                name="strategia"
                class="mt-1 size-5"
                :value="s"
                :checked="configurazione.strategia === s"
                @change="configurazione.impostaStrategia(s)"
              />
              <span class="flex flex-col gap-1">
                <span class="font-semibold">{{ t(`settings.strategy.${s}.title`) }}</span>
                <span class="text-sm text-[var(--testo-tenue)]">
                  {{ t(`settings.strategy.${s}.text`) }}
                </span>
              </span>
            </label>
          </div>
        </BaseCard>

        <BaseCard :title="t('settings.clients.title')" :subtitle="t('settings.clients.sub')">
          <div class="flex flex-col gap-4">
            <p class="text-sm text-[var(--testo-tenue)]">
              {{ t('settings.clients.now') }}
              <BaseBadge tono="accento">
                {{ t(`settings.clients.${piattaforma}`) }}
              </BaseBadge>
            </p>
            <div v-for="p in piattaforme" :key="p" class="flex flex-col gap-1">
              <BaseField
                v-slot="{ id, describedBy }"
                :label="t(`settings.clients.${p}`)"
                :info="t(`settings.clients.${p}Info`)"
              >
                <BaseSelect
                  :id="id"
                  :model-value="configurazione.visualizzatorePer(p).id"
                  :options="
                    configurazione.visualizzatoriDisponibili
                      .filter((c) => c.piattaforme.includes(p) || c.id.startsWith('mio-'))
                      .map((c) => ({ value: c.id, label: c.nome }))
                  "
                  :described-by="describedBy"
                  @update:model-value="configurazione.impostaVisualizzatore(p, String($event))"
                />
              </BaseField>
              <p class="font-mono text-xs break-all text-[var(--testo-tenue)]">
                {{ anteprimaLink(p) }}
              </p>
            </div>

            <details>
              <summary class="cursor-pointer text-sm text-[var(--link)]">
                {{ t('settings.clients.addOther') }}
              </summary>
              <div class="mt-3 flex flex-col gap-3">
                <BaseField v-slot="{ id, describedBy }" :label="t('settings.clients.name')">
                  <BaseInput :id="id" v-model="nuovoNome" :described-by="describedBy" />
                </BaseField>
                <BaseField
                  v-slot="{ id, describedBy }"
                  :label="t('settings.clients.template')"
                  :info="t('settings.clients.templateInfo')"
                >
                  <BaseInput
                    :id="id"
                    v-model="nuovoTemplate"
                    placeholder="https://myclient.tld/e/{pointer}"
                    :described-by="describedBy"
                  />
                </BaseField>
                <BaseAlert v-if="erroreVisualizzatore" tono="pericolo">
                  {{ erroreVisualizzatore }}
                </BaseAlert>
                <BaseButton class="w-fit" size="sm" @click="aggiungiVisualizzatore">
                  {{ t('calendar.add') }}
                </BaseButton>
                <ul
                  v-if="configurazione.visualizzatoriPersonali.length"
                  class="flex flex-col gap-2 text-sm"
                >
                  <li
                    v-for="c in configurazione.visualizzatoriPersonali"
                    :key="c.id"
                    class="flex flex-wrap items-center gap-2"
                  >
                    <span class="flex-1 truncate">{{ c.nome }}</span>
                    <code class="truncate text-xs text-[var(--testo-tenue)]">{{ c.template }}</code>
                    <BaseButton
                      size="sm"
                      variant="fantasma"
                      @click="configurazione.rimuoviVisualizzatore(c.id)"
                    >
                      {{ t('settings.clients.remove') }}
                    </BaseButton>
                  </li>
                </ul>
              </div>
            </details>
          </div>
        </BaseCard>
      </div>

      <!-- ─────────── Download measurement (OP3) ─────────── -->
      <BaseCard :title="t('settings.op3.title')">
        <div class="flex flex-col gap-3">
          <label class="flex items-center gap-3 font-semibold">
            <input
              type="checkbox"
              class="size-5"
              :checked="op3.enabled.value"
              @change="op3.set(($event.target as HTMLInputElement).checked)"
            />
            {{ t('settings.op3.toggle') }}
          </label>
          <p class="text-sm">{{ t('settings.op3.explain') }}</p>
          <p class="text-sm text-[var(--testo-tenue)]">{{ t('settings.op3.note') }}</p>
        </div>
      </BaseCard>

      <!-- ─────────── External services: the key for the known service ─────────── -->
      <BaseCard :title="t('settings.services.title')">
        <div class="flex flex-col gap-3">
          <p class="text-sm">{{ t('settings.services.explain') }}</p>
          <template v-if="servizio.configurato">
            <p class="text-sm">
              {{ t('settings.services.address') }}
              <code>{{ servizio.baseUrl }}</code>
            </p>
            <form class="flex flex-col gap-3" @submit.prevent="salvaChiaveServizio">
              <BaseField
                v-slot="{ id, describedBy }"
                :label="t('settings.services.code')"
                :info="t('settings.services.codeInfo')"
              >
                <BaseInput
                  :id="id"
                  v-model="chiaveServizio"
                  type="password"
                  autocomplete="off"
                  :described-by="describedBy"
                  :placeholder="
                    servizio.apiKey
                      ? t('settings.services.codeSet')
                      : t('settings.services.ifYouHave')
                  "
                />
              </BaseField>
              <div class="flex flex-wrap items-center gap-2">
                <BaseButton type="submit" variant="primario" :disabled="!chiaveServizio.trim()">
                  {{ t('settings.services.save') }}
                </BaseButton>
                <BaseButton
                  v-if="servizio.personalizzato"
                  variant="fantasma"
                  @click="togliChiaveServizio"
                >
                  {{ t('settings.services.remove') }}
                </BaseButton>
                <BaseButton
                  variant="fantasma"
                  :loading="servizio.verificaInCorso"
                  @click="servizio.verifica()"
                >
                  {{ t('settings.services.check') }}
                </BaseButton>
                <BaseBadge v-if="servizio.apiKey" tono="successo">
                  {{ t('settings.services.codeSet') }}
                </BaseBadge>
              </div>
            </form>
            <BaseAlert v-for="o in servizio.ostacoli" :key="o" tono="avviso">{{ o }}</BaseAlert>
            <BaseAlert
              v-if="servizio.salute"
              :tono="servizio.salute.media && servizio.salute.content ? 'successo' : 'pericolo'"
            >
              {{
                servizio.salute.media && servizio.salute.content
                  ? t('settings.services.healthy')
                  : t('settings.services.unhealthy')
              }}
            </BaseAlert>
            <p v-if="chiaveSalvata" class="text-sm" role="status">
              {{ t('settings.services.saved') }}
            </p>
          </template>
          <p v-else class="text-sm text-[var(--testo-tenue)]">
            {{ t('settings.services.none') }}
            <BaseSoon />
          </p>
        </div>
      </BaseCard>

      <!-- ─────────── Advanced: endpoints for this browser ─────────── -->
      <BaseCard :title="t('settings.advanced.title')" :subtitle="t('settings.advanced.sub')">
        <BaseAlert v-if="config.errore" tono="pericolo" class="mb-4">
          {{ t('settings.advanced.invalid', { reason: config.errore }) }}
        </BaseAlert>

        <form class="flex flex-col gap-5" @submit.prevent="salvaEndpoint">
          <BaseField
            v-for="campo in campiEndpoint"
            :key="campo.chiave"
            v-slot="{ id, describedBy }"
            :label="t(`settings.advanced.fields.${campo.chiave}.label`)"
            :info="t(`settings.advanced.fields.${campo.chiave}.info`)"
          >
            <div class="flex flex-col gap-1">
              <BaseTextarea
                v-if="campo.multiplo"
                :id="id"
                v-model="bozzaEndpoint[campo.chiave]"
                :rows="2"
                :placeholder="
                  campo.schema === 'wss'
                    ? 'wss://one.example, wss://two.example'
                    : 'https://one.example'
                "
                :described-by="describedBy"
              />
              <BaseInput
                v-else
                :id="id"
                v-model="bozzaEndpoint[campo.chiave]"
                :placeholder="campo.schema === 'wss' ? 'wss://private.example' : 'https://…'"
                :described-by="describedBy"
              />
              <p class="text-xs">
                <BaseBadge v-if="configurazione.sovrascritto(campo.chiave)" tono="accento">
                  {{ t('settings.advanced.yours') }}
                </BaseBadge>
                <BaseBadge v-else>{{ t('settings.advanced.fromEnv') }}</BaseBadge>
              </p>
            </div>
          </BaseField>

          <BaseAlert v-if="erroreEndpoint" tono="pericolo">{{ erroreEndpoint }}</BaseAlert>
          <BaseAlert v-else-if="salvato" tono="successo">
            {{ t('settings.advanced.saved') }}
          </BaseAlert>

          <div class="flex flex-wrap gap-2">
            <BaseButton type="submit" variant="primario">
              {{ t('settings.advanced.save') }}
            </BaseButton>
            <BaseButton
              v-if="configurazione.personalizzata"
              variant="fantasma"
              @click="tornaAiDefault"
            >
              {{ t('settings.advanced.reset') }}
            </BaseButton>
            <BaseButton to="/tools/diagnostics" variant="fantasma">
              {{ t('settings.advanced.check') }} →
            </BaseButton>
          </div>
        </form>
      </BaseCard>
    </ClientOnly>
  </div>
</template>
