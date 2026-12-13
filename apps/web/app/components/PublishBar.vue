<script setup lang="ts">
import type { PropType } from 'vue'

import type { EventDraft } from '~/composables/useEventDraft'

/**
 * The bottom of every form that publishes: one «Sign and publish», with the
 * page's secondary actions beside it (save a draft…), the progress and the
 * error. Publishing builds the event from the fields of the moment, signs it
 * — a locked key asks its password on the spot — and sends it. Without a key
 * that can sign it says so, with the way to fix it, instead of a dead button.
 */
const props = defineProps({
  bozza: { type: Object as PropType<EventDraft>, required: true },
  /** Builds the event from the form (`bozza.costruisci`); false when the kind refuses it. */
  componi: { type: Function as PropType<() => boolean | Promise<boolean>>, required: true },
  disabled: { type: Boolean, default: false },
  label: { type: String, default: '' },
  /**
   * The form has changed since the event went out: the main button comes
   * back, so a correction is published from the same page. Without it, the
   * only way on after a publication is «another», which empties the form.
   */
  ripubblica: { type: Boolean, default: false },
})
const emit = defineEmits<{ restart: [] }>()

const { t } = useI18n()
const identita = useIdentity()
const signIn = useSignIn()

async function pubblica(): Promise<void> {
  if (!(await props.componi())) return
  await props.bozza.firmaEPubblica()
}
</script>

<template>
  <ClientOnly>
    <div class="flex flex-col gap-3">
      <BaseAlert v-if="!identita.autenticato" tono="avviso">
        <span class="flex flex-wrap items-center justify-between gap-3">
          {{ t('publishBar.signIn') }}
          <BaseButton size="sm" variant="primario" @click="signIn.show()">
            {{ t('common.signIn') }}
          </BaseButton>
        </span>
      </BaseAlert>
      <BaseAlert v-else-if="identita.modo === 'readonly'" tono="avviso">
        <span class="flex flex-wrap items-center justify-between gap-3">
          {{ t('publishBar.readOnly') }}
          <BaseButton size="sm" to="/settings">{{ t('nav.settings') }}</BaseButton>
        </span>
      </BaseAlert>

      <div class="flex flex-wrap items-center gap-2">
        <template v-if="identita.puoFirmare">
          <BaseButton
            v-if="!bozza.pubblicato.value || ripubblica"
            variant="primario"
            :loading="bozza.inCorso.value || bozza.invio.inCorso.value"
            :disabled="disabled"
            @click="pubblica"
          >
            {{ label || t('compose.signAndPublish') }}
          </BaseButton>
          <BaseButton
            v-if="bozza.pubblicato.value"
            :variant="ripubblica ? 'secondario' : 'primario'"
            @click="emit('restart')"
          >
            {{ t('publishBar.another') }}
          </BaseButton>
        </template>
        <slot />
      </div>

      <PublishProgress :invio="bozza.invio" />
      <BaseAlert v-if="bozza.errore.value" tono="pericolo">{{ bozza.errore.value }}</BaseAlert>
    </div>
  </ClientOnly>
</template>
