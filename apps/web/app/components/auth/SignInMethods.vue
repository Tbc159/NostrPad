<script setup lang="ts">
import {
  allKindDefinitions,
  collegaBunker,
  invitoNostrConnect,
  passwordStrength,
  type InvitoConnessione,
} from '@nmc/nostr-core'
import { renderSVG } from 'uqr'

/**
 * The ways in with a key you already have: a browser extension (NIP-07), a
 * remote signer (NIP-46: Amber scans a QR code, or a bunker address), your
 * nsec protected by a password, or read-only with the public key.
 *
 * Creating a new key is not here: it is the welcome guide's first step.
 */
const emit = defineEmits<{ done: [] }>()
const { t } = useI18n()
const identita = useIdentity()
onMounted(() => identita.rilevaEstensione())

type Method = 'extension' | 'remote' | 'nsec' | 'readonly'
const method = ref<Method>('extension')
const error = ref<string | null>(null)
const busy = ref(false)

const secret = ref('')
const password = ref('')
const repeat = ref('')
const npub = ref('')
const strength = computed(() => passwordStrength(password.value))
const strengthColour = ['var(--pericolo)', 'var(--avviso)', 'var(--avviso)', 'var(--successo)']

function choose(m: Method): void {
  method.value = m
  error.value = null
  if (m === 'remote') void startInvite()
  else stopInvite()
}

// ── Remote signer (NIP-46) ─────────────────────────────────────────────
/*
 * The QR code is a `nostrconnect://` address: a session key made here, a
 * secret, the relays to meet on and the permissions asked — signing the kinds
 * NostrPad publishes, and NIP-44 for the encrypted drafts. Amber scans it,
 * shows who is asking, and answers on those relays. On the phone itself the
 * same address opens the signer app directly.
 */
const pool = useRelayPool()
const { public: pub } = useRuntimeConfig()
const nip46Relays = String(pub.nip46Relays ?? '')
  .split(',')
  .map((r) => r.trim())
  .filter(Boolean)
const kindsToSign = [...new Set([...allKindDefinitions().map((d) => d.kind), 5, 15128])]

const invite = shallowRef<InvitoConnessione | null>(null)
const qr = computed(() =>
  invite.value ? renderSVG(invite.value.uri, { border: 1, ecc: 'L' }) : '',
)
const waiting = ref(false)
const copied = ref(false)
const bunkerUri = ref('')
let abort: AbortController | null = null

async function startInvite(): Promise<void> {
  stopInvite()
  if (!pool) return void (error.value = t('publish.noPool'))
  try {
    invite.value = invitoNostrConnect({
      pool,
      relays: nip46Relays,
      nome: 'NostrPad',
      url: window.location.origin + useRuntimeConfig().app.baseURL,
      kinds: kindsToSign,
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return
  }
  abort = new AbortController()
  waiting.value = true
  try {
    const session = await invite.value.attendi(abort.signal)
    identita.accediConFirmatarioRemoto(session)
    invite.value = null
    emit('done')
  } catch (e) {
    // Closing the dialog or choosing another method aborts the wait: not an error.
    if (!abort?.signal.aborted) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    waiting.value = false
  }
}

function stopInvite(): void {
  abort?.abort()
  abort = null
  invite.value = null
}
onBeforeUnmount(stopInvite)

async function copyInvite(): Promise<void> {
  if (!invite.value) return
  await navigator.clipboard.writeText(invite.value.uri)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

async function withBunker(): Promise<void> {
  error.value = null
  if (!pool) return void (error.value = t('publish.noPool'))
  busy.value = true
  try {
    const session = await collegaBunker({ pool, uri: bunkerUri.value, kinds: kindsToSign })
    stopInvite()
    identita.accediConFirmatarioRemoto(session)
    bunkerUri.value = ''
    emit('done')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

async function withExtension(): Promise<void> {
  error.value = null
  busy.value = true
  try {
    await identita.accediConEstensione()
    emit('done')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

function withKey(): void {
  error.value = null
  if (password.value !== repeat.value) return void (error.value = t('signIn.passwordsDiffer'))
  if (password.value.length < 8) return void (error.value = t('signIn.passwordTooShort'))
  try {
    identita.accediConChiave(secret.value, password.value)
    // Sensitive material does not linger in memory or reappear on return.
    secret.value = ''
    password.value = ''
    repeat.value = ''
    emit('done')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function readOnly(): void {
  error.value = null
  try {
    identita.accediSolaLettura(npub.value)
    npub.value = ''
    emit('done')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <!-- Browser extension -->
    <div class="opt" :class="{ on: method === 'extension' }">
      <AppIcon name="out" class="text-[var(--link)]" />
      <div class="flex flex-1 flex-col gap-2">
        <button type="button" class="opt-head" @click="choose('extension')">
          <strong>{{ t('signIn.extension') }}</strong>
          <span class="text-sm text-[var(--testo-tenue)]">{{ t('signIn.extensionHint') }}</span>
        </button>
        <template v-if="method === 'extension'">
          <BaseAlert v-if="!identita.estensioneDisponibile" tono="avviso">
            {{ t('signIn.noExtension') }}
          </BaseAlert>
          <BaseButton
            variant="primario"
            size="sm"
            class="w-fit"
            :loading="busy"
            :disabled="!identita.estensioneDisponibile"
            @click="withExtension"
          >
            {{ t('signIn.connectExtension') }}
          </BaseButton>
        </template>
      </div>
    </div>

    <!-- Remote signer: Amber's QR code, or a bunker address -->
    <div class="opt" :class="{ on: method === 'remote' }">
      <AppIcon name="relay" class="text-[var(--link)]" />
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <button type="button" class="opt-head" @click="choose('remote')">
          <strong>{{ t('signIn.remote') }}</strong>
          <span class="text-sm text-[var(--testo-tenue)]">{{ t('signIn.remoteHint') }}</span>
        </button>
        <template v-if="method === 'remote'">
          <div v-if="invite" class="flex flex-wrap items-start gap-4">
            <!-- eslint-disable-next-line vue/no-v-html -- an SVG made here from our own address -->
            <div class="qr" role="img" :aria-label="t('signIn.qrLabel')" v-html="qr" />
            <div class="flex min-w-0 flex-1 flex-col gap-2 text-sm">
              <p>{{ t('signIn.qrHow') }}</p>
              <p class="flex items-center gap-2 text-[var(--testo-tenue)]">
                <span
                  v-if="waiting"
                  class="h-2 w-2 animate-pulse rounded-full bg-[var(--accento)]"
                />
                {{ t('signIn.qrWaiting') }}
              </p>
              <div class="flex flex-wrap gap-2">
                <BaseButton size="sm" variant="primario" :to="invite.uri" external>
                  {{ t('signIn.openSigner') }}
                </BaseButton>
                <BaseButton size="sm" @click="copyInvite">
                  {{ copied ? t('feed.copied') : t('signIn.copyCode') }}
                </BaseButton>
              </div>
            </div>
          </div>
          <BaseButton v-else size="sm" class="w-fit" @click="startInvite">
            {{ t('signIn.newCode') }}
          </BaseButton>

          <details class="text-sm">
            <summary class="cursor-pointer font-semibold">{{ t('signIn.bunker') }}</summary>
            <form class="mt-2 flex flex-col gap-2" @submit.prevent="withBunker">
              <BaseField v-slot="{ id, describedBy }" :label="t('signIn.bunkerAddress')">
                <BaseInput
                  :id="id"
                  v-model="bunkerUri"
                  placeholder="bunker://…"
                  autocomplete="off"
                  :described-by="describedBy"
                />
              </BaseField>
              <BaseButton
                type="submit"
                size="sm"
                class="w-fit"
                :loading="busy"
                :disabled="!bunkerUri.trim().startsWith('bunker://')"
              >
                {{ t('signIn.connectBunker') }}
              </BaseButton>
            </form>
          </details>
        </template>
      </div>
    </div>

    <!-- Your nsec, encrypted with a password -->
    <div class="opt" :class="{ on: method === 'nsec' }">
      <AppIcon name="key" class="text-[var(--link)]" />
      <div class="flex flex-1 flex-col gap-3">
        <button type="button" class="opt-head" @click="choose('nsec')">
          <strong>{{ t('signIn.nsec') }}</strong>
          <span class="text-sm text-[var(--testo-tenue)]">{{ t('signIn.nsecHint') }}</span>
        </button>
        <form v-if="method === 'nsec'" class="flex flex-col gap-3" @submit.prevent="withKey">
          <BaseField
            v-slot="{ id, describedBy }"
            :label="t('signIn.privateKey')"
            :hint="t('signIn.privateKeyHint')"
            required
          >
            <BaseInput
              :id="id"
              v-model="secret"
              type="password"
              autocomplete="off"
              placeholder="nsec1…"
              :described-by="describedBy"
            />
          </BaseField>
          <div class="grid gap-3 sm:grid-cols-2">
            <BaseField
              v-slot="{ id, describedBy }"
              :label="t('signIn.password')"
              :info="t('signIn.passwordInfo')"
              required
            >
              <BaseInput
                :id="id"
                v-model="password"
                type="password"
                autocomplete="new-password"
                :described-by="describedBy"
              />
            </BaseField>
            <BaseField v-slot="{ id, describedBy }" :label="t('signIn.repeat')" required>
              <BaseInput
                :id="id"
                v-model="repeat"
                type="password"
                autocomplete="new-password"
                :described-by="describedBy"
              />
            </BaseField>
          </div>
          <div v-if="password" class="flex items-center gap-2 text-xs">
            <div class="h-1 w-24 overflow-hidden rounded-full bg-[var(--sfondo-alt)]">
              <div
                class="h-full transition-all"
                :style="{
                  width: `${((strength.score + 1) / 4) * 100}%`,
                  backgroundColor: strengthColour[strength.score],
                }"
              />
            </div>
            <span :style="{ color: strengthColour[strength.score] }">{{ strength.label }}</span>
          </div>
          <BaseButton type="submit" variant="primario" size="sm" class="w-fit">
            {{ t('signIn.useKey') }}
          </BaseButton>
        </form>
      </div>
    </div>

    <!-- Read-only -->
    <div class="opt" :class="{ on: method === 'readonly' }">
      <AppIcon name="user" class="text-[var(--link)]" />
      <div class="flex flex-1 flex-col gap-3">
        <button type="button" class="opt-head" @click="choose('readonly')">
          <strong>{{ t('signIn.readOnly') }}</strong>
          <span class="text-sm text-[var(--testo-tenue)]">{{ t('signIn.readOnlyHint') }}</span>
        </button>
        <form v-if="method === 'readonly'" class="flex flex-col gap-3" @submit.prevent="readOnly">
          <BaseField
            v-slot="{ id, describedBy }"
            :label="t('signIn.publicKey')"
            :hint="t('signIn.publicKeyHint')"
            required
          >
            <BaseInput :id="id" v-model="npub" placeholder="npub1…" :described-by="describedBy" />
          </BaseField>
          <BaseButton type="submit" variant="primario" size="sm" class="w-fit">
            {{ t('signIn.enterReadOnly') }}
          </BaseButton>
        </form>
      </div>
    </div>

    <BaseAlert v-if="error" tono="pericolo">{{ error }}</BaseAlert>
  </div>
</template>

<style scoped>
.opt {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 14px 16px;
  border: 1.5px solid var(--bordo);
  border-radius: 16px;
  background: var(--superficie);
}
.opt.on {
  border-color: var(--accento);
  background: var(--accento-tenue);
}
.opt-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  background: none;
  border: 0;
  padding: 0;
  color: var(--testo);
  cursor: pointer;
}
.qr {
  width: 200px;
  max-width: 100%;
  flex: none;
  padding: 8px;
  border-radius: 14px;
  background: #fff;
  color: #000;
}
.qr :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
}
</style>
