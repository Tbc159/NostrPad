<script setup lang="ts">
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import StarterKit from '@tiptap/starter-kit'
import { EditorContent, useEditor } from '@tiptap/vue-3'

/**
 * The editor for an article's body: you write while seeing the result.
 *
 * The published content stays **Markdown** — NIP-23 wants it and so do the
 * readers that do not come through here — but writing it requires no knowledge
 * of its symbols. The «Markdown» button shows the real source and lets it be
 * edited: seeing what you are publishing must not be a privilege.
 *
 * **Why Tiptap and not a `contenteditable` of our own.** The first version
 * used `document.execCommand`: headings and lists came out at random, because
 * that API is deprecated, behaves differently in every browser and has no
 * model of the document — it moves tags and hopes. Tiptap sits on ProseMirror,
 * which has a real schema: a heading is a `heading` node, a list is a
 * `bulletList` node, and the selection cannot produce impossible states. On
 * top of that the buttons can say whether they are active, and from the
 * keyboard the shortcuts everybody knows work.
 *
 * No tables: `StarterKit` has none, and there is no need to add them — an
 * article on Nostr is text, and the round trip to Markdown would not rebuild
 * them anyway.
 */

const testo = defineModel<string>({ default: '' })
const { t } = useI18n()

const props = withDefaults(defineProps<{ righe?: number }>(), { righe: 18 })

/*
 * The box keeps the height of `righe` lines whatever the text's length: a long
 * article scrolls inside it, as the short posts' textarea does, instead of
 * stretching the page. Its bottom edge can be dragged to make it taller. The
 * three views — formatted, Markdown, preview — share the same height, so
 * switching between them does not make the page jump.
 */
const altezza = computed(() => ({ '--righe': String(props.righe) }))

const modo = ref<'formattato' | 'markdown'>('formattato')
/** «Write» edits; «Preview» shows the text as it will be read, in the same box. */
const scheda = ref<'scrivi' | 'anteprima'>('scrivi')
const htmlAnteprima = computed(() => renderMarkdown(testo.value))
const problemi = computed(() => costruttiNonRicostruibili(testo.value))

/*
 * `useEditor` builds the editor in `onMounted` and destroys it by itself: in
 * SSR it is not born at all, which is right — ProseMirror wants a DOM, and
 * rendering it on the server would give a page that does not match the
 * hydrated one.
 */
const editor = useEditor({
  extensions: [
    StarterKit.configure({
      // An article has sections, not a heading inside the heading: the
      // article's title is a field of its own, so here we start from the H2.
      heading: { levels: [2, 3, 4] },
      link: false,
    }),
    Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
    // Pictures by address: without the node an article's images would be
    // dropped on the way into the editor and lost on the way out.
    Image.configure({ inline: false, allowBase64: false }),
  ],
  content: renderMarkdown(testo.value),
  editorProps: {
    attributes: {
      class: 'prose-nmc focus:outline-none',
      'aria-label': t('editor.label'),
    },
  },
  onUpdate: ({ editor: e }) => {
    // The published source stays the Markdown: it is rewritten on every
    // change, so no state survives inside the editor alone.
    testo.value = markdownDaHtml(e.getHTML())
  },
})

/*
 * Markdown changed from outside (a draft picked up again, an article reopened)
 * has to appear in the editor; what comes **from** the editor must not, or the
 * cursor would jump to the start on every character.
 *
 * The safeguard lives here too, and not on mount: a reopened article arrives
 * from the relays *later*, and a check made once only would always see an
 * empty text. It was the defect the test in the browser uncovered.
 */
watch(testo, (nuovo) => {
  const e = editor.value
  if (!e || markdownDaHtml(e.getHTML()) === nuovo) return
  if (problemi.value.length) {
    modo.value = 'markdown'
    return
  }
  e.commands.setContent(renderMarkdown(nuovo), { emitUpdate: false })
})

onMounted(() => {
  if (problemi.value.length) modo.value = 'markdown'
})

function cambiaModo(): void {
  if (modo.value === 'formattato') {
    modo.value = 'markdown'
    return
  }
  modo.value = 'formattato'
  // On the way back, the editor shows what was written by hand — and takes the
  // focus again with the cursor at the end: whoever returns from the source
  // wants to go on writing, not to look for where they left off.
  const e = editor.value
  if (!e) return
  e.chain().setContent(renderMarkdown(testo.value), { emitUpdate: false }).focus('end').run()
}

/**
 * The link: the address is asked for and applied to the selection.
 *
 * Without a selection there is no text to make clickable, and the address is
 * inserted as the link's text — which is what whoever pastes a URL into a
 * message expects.
 */
function link(): void {
  const e = editor.value
  if (!e) return
  const attuale = (e.getAttributes('link').href as string | undefined) ?? 'https://'
  const url = window.prompt(t('editor.linkPrompt'), attuale)
  if (url === null) return
  if (url.trim() === '') {
    e.chain().focus().unsetLink().run()
    return
  }
  if (e.state.selection.empty) {
    e.chain().focus().insertContent(`<a href="${url}">${url}</a>`).run()
    return
  }
  e.chain().focus().setLink({ href: url }).run()
}

/*
 * The picture: chosen like every other image of the app — upload a file,
 * one already on your Blossom servers, or an address — then inserted at the
 * cursor. In the Markdown source it is appended as `![](url)`.
 */
const dialogoImmagine = ref(false)
const urlImmagine = ref('')
function apriImmagine(): void {
  urlImmagine.value = ''
  dialogoImmagine.value = true
}
function inserisciImmagine(): void {
  const src = urlImmagine.value.trim()
  dialogoImmagine.value = false
  if (!src) return
  if (modo.value === 'markdown') {
    testo.value = `${testo.value.trimEnd()}\n\n![](${src})\n`
    return
  }
  editor.value?.chain().focus().setImage({ src }).run()
}

/**
 * The toolbar: only what is needed to write an article, with names that are
 * recognisable. `attivo` lights the button up when the cursor is inside that
 * format — without it, there is no telling whether bold is on or off.
 */
/*
 * `@mousedown.prevent` on the toolbar's buttons: without it the click takes
 * the focus away from the editor and the cursor moves, so the command applies
 * to the wrong place — or to nothing. It is the canonical pattern of a
 * ProseMirror toolbar, and the reason a hand-made editor gets headings and
 * lists wrong in particular, those acting on the block and not on the word.
 */
interface Strumento {
  nome: string
  etichetta: string
  scorciatoia?: string
  azione: () => void
  attivo?: () => boolean
  classe?: string
}

const strumenti = computed<Strumento[]>(() => {
  const e = editor.value
  if (!e) return []
  const c = () => e.chain().focus()
  return [
    {
      nome: t('editor.tools.bold'),
      etichetta: 'B',
      scorciatoia: 'Ctrl+B',
      classe: 'font-bold',
      azione: () => c().toggleBold().run(),
      attivo: () => e.isActive('bold'),
    },
    {
      nome: t('editor.tools.italic'),
      etichetta: 'I',
      scorciatoia: 'Ctrl+I',
      classe: 'italic',
      azione: () => c().toggleItalic().run(),
      attivo: () => e.isActive('italic'),
    },
    {
      // One button for headings: a section (H2), pressed again a subsection
      // (H3), then back to text.
      nome: t('editor.tools.heading'),
      etichetta: 'H',
      azione: () =>
        e.isActive('heading', { level: 2 })
          ? c().toggleHeading({ level: 3 }).run()
          : e.isActive('heading', { level: 3 })
            ? c().setParagraph().run()
            : c().toggleHeading({ level: 2 }).run(),
      attivo: () => e.isActive('heading'),
    },
    {
      nome: t('editor.tools.link'),
      etichetta: '🔗︎',
      scorciatoia: 'Ctrl+K',
      azione: link,
      attivo: () => e.isActive('link'),
    },
    {
      nome: t('editor.tools.bullets'),
      etichetta: '•',
      azione: () => c().toggleBulletList().run(),
      attivo: () => e.isActive('bulletList'),
    },
    {
      nome: t('editor.tools.numbers'),
      etichetta: '1.',
      azione: () => c().toggleOrderedList().run(),
      attivo: () => e.isActive('orderedList'),
    },
    {
      nome: t('editor.tools.quote'),
      etichetta: '❝',
      azione: () => c().toggleBlockquote().run(),
      attivo: () => e.isActive('blockquote'),
    },
    {
      nome: t('editor.tools.image'),
      etichetta: '▣',
      azione: apriImmagine,
    },
  ]
})

/*
 * Ctrl+K is not among Tiptap's shortcuts because the link needs to ask for the
 * address, and an extension cannot open a dialog on the application's behalf.
 */
function tasti(evento: KeyboardEvent): void {
  if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'k') {
    evento.preventDefault()
    link()
  }
}
</script>

<template>
  <div class="flex flex-col gap-0">
    <div class="tabs" role="tablist" :aria-label="t('editor.toolbar')">
      <button
        type="button"
        role="tab"
        :aria-selected="scheda === 'scrivi'"
        :class="{ on: scheda === 'scrivi' }"
        @click="scheda = 'scrivi'"
      >
        {{ t('editor.write') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="scheda === 'anteprima'"
        :class="{ on: scheda === 'anteprima' }"
        @click="scheda = 'anteprima'"
      >
        {{ t('editor.preview') }}
      </button>
    </div>

    <div class="md mt-3">
      <div class="mdbar" role="toolbar" :aria-label="t('editor.toolbar')">
        <template v-if="modo === 'formattato' || scheda === 'anteprima'">
          <button
            v-for="s in strumenti"
            :key="s.nome"
            type="button"
            class="mdb"
            :class="[s.classe, { on: scheda === 'scrivi' && s.attivo?.() }]"
            :title="s.scorciatoia ? `${s.nome} (${s.scorciatoia})` : s.nome"
            :aria-label="s.nome"
            :aria-pressed="scheda === 'scrivi' ? (s.attivo?.() ?? false) : false"
            :disabled="scheda === 'anteprima'"
            @mousedown.prevent
            @click="s.azione"
          >
            {{ s.etichetta }}
          </button>
        </template>
        <template v-else>
          <span class="px-2 text-xs text-[var(--testo-tenue)]">{{ t('editor.rawNote') }}</span>
          <button
            type="button"
            class="mdb"
            :title="t('editor.tools.image')"
            :aria-label="t('editor.tools.image')"
            @click="apriImmagine"
          >
            ▣
          </button>
        </template>

        <button
          v-if="scheda === 'scrivi'"
          type="button"
          class="mdb ml-auto px-3 text-xs"
          @click="cambiaModo"
        >
          {{ modo === 'formattato' ? 'Markdown' : t('editor.backToFormatted') }}
        </button>
      </div>

      <BaseAlert
        v-if="problemi.length && modo === 'markdown' && scheda === 'scrivi'"
        tono="avviso"
        class="m-2"
      >
        {{
          t('editor.problems', {
            list: problemi.map((p) => `${p.nome} (${t('editor.line')} ${p.riga})`).join(', '),
          })
        }}
      </BaseAlert>

      <!--
        The initial HTML goes through renderMarkdown, hence through DOMPurify:
        what enters the editor is cleaned up already. From here on the document
        is governed by ProseMirror's schema, which accepts only the nodes
        declared above — it is the second reason other people's HTML cannot get
        through. The editor stays mounted while the preview is shown, so the
        cursor and the undo history survive the switch.
      -->
      <div
        v-show="scheda === 'scrivi' && modo === 'formattato'"
        class="mdarea scrittura"
        :style="altezza"
        @keydown="tasti"
      >
        <EditorContent :editor="editor" />
      </div>

      <textarea
        v-if="scheda === 'scrivi' && modo === 'markdown'"
        id="corpo"
        v-model="testo"
        class="mdarea mdraw"
        :style="altezza"
        :rows="righe"
        :placeholder="t('editor.rawPlaceholder')"
      />

      <!-- eslint-disable-next-line vue/no-v-html -- renderMarkdown sanitises with DOMPurify -->
      <div
        v-if="scheda === 'anteprima'"
        class="mdarea prose-nmc"
        :style="altezza"
        v-html="htmlAnteprima"
      />
    </div>

    <BaseDialog
      :open="dialogoImmagine"
      :label="t('editor.tools.image')"
      @close="dialogoImmagine = false"
    >
      <MediaCampoImmagine v-model="urlImmagine" :label="t('editor.tools.image')" misura="" />
      <div class="flex justify-end gap-2">
        <BaseButton @click="dialogoImmagine = false">{{ t('picker.cancel') }}</BaseButton>
        <BaseButton variant="primario" :disabled="!urlImmagine.trim()" @click="inserisciImmagine">
          {{ t('editor.insert') }}
        </BaseButton>
      </div>
    </BaseDialog>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--bordo);
}
.tabs button {
  min-height: 46px;
  padding: 0 16px;
  border: 0;
  border-bottom: 3px solid transparent;
  margin-bottom: -1px;
  background: transparent;
  color: var(--testo-tenue);
  font: 600 15px var(--font-sans);
  cursor: pointer;
}
.tabs button.on {
  border-color: var(--accento-forte);
  color: var(--testo);
}
.mdb[disabled] {
  opacity: 0.35;
  cursor: default;
}
.mdarea :deep(img) {
  max-width: 100%;
  border-radius: 10px;
}
.md {
  border: 1px solid var(--bordo);
  border-radius: 14px;
  overflow: hidden;
  background: var(--superficie);
}
.md:focus-within {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}
.mdbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 6px;
  border-bottom: 1px solid var(--bordo);
  background: var(--sfondo-alt);
}
.mdb {
  min-width: 40px;
  min-height: 40px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--testo);
  font: 600 15px var(--font-sans);
  cursor: pointer;
}
.mdb:hover {
  background: var(--superficie);
}
.mdb.on {
  background: var(--accento-tenue);
}
.mdarea {
  display: block;
  width: 100%;
  /* `righe` lines of 1.6rem, plus the vertical padding. */
  height: calc(var(--righe, 18) * 1.6rem + 28px);
  min-height: 10rem;
  overflow-y: auto;
  resize: vertical;
  padding: 14px 16px;
  font: 16px/1.6 var(--font-sans);
  color: var(--testo);
  background: var(--superficie);
}
.mdarea :deep(.ProseMirror) {
  outline: none;
}
/*
 * The editable area fills the box even when the text is short: a click on the
 * empty space below the last line still lands in the editor.
 */
.scrittura {
  display: flex;
  flex-direction: column;
}
.scrittura > :deep(div) {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
}
.scrittura :deep(.ProseMirror) {
  flex: 1 0 auto;
}
.mdraw {
  border: 0;
  font-family: var(--font-mono);
  font-size: 15px;
  outline: none;
}
</style>
