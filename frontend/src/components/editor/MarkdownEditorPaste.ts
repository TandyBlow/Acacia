import { insertImages } from './MarkdownEditorImages'
import { Lexer } from 'marked'
import DOMPurify from 'dompurify'
import { mathMigrationRegex, migrateMathStrings } from '@tiptap/extension-mathematics'
import type { Editor } from '@tiptap/core'
import type { EditorView } from 'prosemirror-view'
import { parseMarkdownWithIntegrity } from './MarkdownEditorMarkdown'
import { buildPlainTextDoc, maskCodeRegions, normalizePastedText, sanitizeMarkdownSource } from './MarkdownEditorMarkdownUtil'
import type { MarkdownEditorContext } from './MarkdownEditorContext'

const PROSEMIRROR_SLICE_MIME = 'application/x-prosemirror-slice'

// Recover a standalone diagram only when the HTML clipboard explicitly
// supplies source. Flattened SVG labels alone do not identify graph edges.
function diagramFromHtml(html: string, plain: string): string | null {
  if (!html.includes('mermaid') || plain.includes('\x60\x60\x60')) return null
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['pre', 'code'], ALLOWED_ATTR: ['class', 'data-language'],
    RETURN_DOM_FRAGMENT: true,
  })
  const nodes = fragment.querySelectorAll('pre')
  const pre = nodes[0]
  if (nodes.length !== 1 || !pre ||
      !(pre.matches('[data-language="mermaid"],.mermaid,.language-mermaid') ||
        pre.querySelector('code.language-mermaid'))) return null
  const source = pre.textContent?.trim()
  if (!source || fragment.textContent?.trim() !== source || source.includes('\x60\x60\x60')) return null
  if (plain.trim() && plain.trim() !== source && !/^\\?#chatgpt-mermaid-[^\n]+$/.test(plain.trim())) return null
  return '\x60\x60\x60mermaid\n' + source + '\n\x60\x60\x60'
}

function preparePaste(text: string): string {
  const code = maskCodeRegions(text)
  // One separator preserves Markdown paragraph boundaries without empty paragraphs.
  const compact = code.restore(code.protected
    .replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')
    .replace(/\n(?:[ \t]*\n)+/g, '\n\n'))
  if (/^(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\b/i.test(compact) &&
      /-->|==>|-\.->/.test(compact) && !compact.includes('\x60\x60\x60') &&
      !/\n(?:#{1,6} |\n[^ \t])/.test(compact)) {
    return '\x60\x60\x60mermaid\n' + compact + '\n\x60\x60\x60'
  }
  return compact
}

function normalizeClipboardMarkdown(source: string): string {
  const code = maskCodeRegions(source)
  // ChatGPT can flatten SVG styles and node labels onto the same line.
  // Require the matching diagram ID and terminal font rule; keep the labels.
  const converted = code.protected
    .replace(/^\\?#(chatgpt-mermaid-[\w\\-]+)\{font-family:[^\n\x00]*?#\1 :root\{--mermaid-font-family:[^{}\n\x00]+;\}/gm, '')
    .replace(/^( {0,3})(\\{1,2})\[([^$\x00]*?)\2\][ \t]*$/gm, (raw, indent, _slashes, body) =>
      body.trim() ? `${indent}$$\n${body.trim()}\n$$` : raw)
    .replace(/(?<!\\)(\\{1,2})\(([^$\n\x00]+?)\1\)/g, (raw, _slashes, body) =>
      body.trim() ? '$' + body.trim() + '$' : raw)
  return code.restore(converted)
}

function parseClipboard(editor: Editor, source: string) {
  const normalized = normalizeClipboardMarkdown(source)
  const parsed = parseMarkdownWithIntegrity(editor, normalized)
  if (parsed.doc && parsed.integrity.ok) return parsed.doc

  // Recover independent blocks only when the lexer accounts for every
  // character. Keep reference definitions and multiline math together.
  const fallback = () => buildPlainTextDoc(source)
  if (normalized.includes('$$') || source.includes('$$')) return fallback()
  try {
    const blocks = Lexer.lex(source, { gfm: true, breaks: true })
    if (blocks.length > 500 || blocks.map(b => b.raw).join('') !== source ||
        blocks.some(b => b.type === 'def') || Object.keys(blocks.links).length) return fallback()
    const units = blocks.filter(b => b.type !== 'space')
    if (units.length < 2) return fallback()
    const content = units.flatMap(({ raw }) => {
      const text = raw.replace(/\n+$/, '')
      const part = parseMarkdownWithIntegrity(editor, normalizeClipboardMarkdown(text))
      if (part.integrity.ok && part.doc?.content?.length) return part.doc.content
      return buildPlainTextDoc(text).content ?? []
    })
    const doc = { type: 'doc', content }
    editor.schema.nodeFromJSON(doc).check()
    return doc
  } catch {
    return fallback()
  }
}

export function createMarkdownEditorHandlers(
  ctx: MarkdownEditorContext,
  chat: { sendInlineMessage: () => Promise<void> },
) {
  const editorProps = {
    attributes: {
      class: 'editor-prose',
      spellcheck: 'false',
    },
    transformPastedHTML: (html: string) =>
      DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
      }),
    transformPastedText: (text: string) => normalizePastedText(text),
    handleDrop: (view: EditorView, event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!files.some(file => file.type.startsWith('image/')) || view.dragging) return false
      event.preventDefault()
      const target = view.posAtCoords({ left: event.clientX, top: event.clientY })
      void insertImages(ctx, files, target?.pos)
      return true
    },
    handlePaste: (_view: EditorView, event: ClipboardEvent) => {
      if (!ctx.editor.value || !event.clipboardData) {
        return false
      }

      const files = Array.from(event.clipboardData.files ?? [])
      if (files.some(file => file.type.startsWith('image/')) &&
          !event.clipboardData.getData('text/plain').trim()) {
        event.preventDefault()
        void insertImages(ctx, files)
        return true
      }

      const clipboardTypes = Array.from(event.clipboardData.types)
      if (clipboardTypes.includes(PROSEMIRROR_SLICE_MIME)) {
        return false
      }

      // Per Clipboard API spec, getData() throws DOMException for types
      // not present in clipboardData.types. We check types first so this
      // should never throw; a throw here is a real bug worth surfacing.
      const markdownText = clipboardTypes.includes('text/markdown')
        ? event.clipboardData.getData('text/markdown')
        : ''
      const plainText = clipboardTypes.includes('text/plain')
        ? event.clipboardData.getData('text/plain')
        : ''

      if (_view.state.selection.$from.parent.type.spec.code) return false
      const diagram = !markdownText && clipboardTypes.includes('text/html')
        ? diagramFromHtml(event.clipboardData.getData('text/html'), plainText)
        : null
      const source = preparePaste(sanitizeMarkdownSource(normalizePastedText(markdownText || diagram || plainText)))
      if (!source) {
        return false
      }

      const safeDoc = parseClipboard(ctx.editor.value, source)
      const insertContent = Array.isArray(safeDoc.content) ? safeDoc.content : []

      event.preventDefault()
      if (insertContent.length === 0) {
        return ctx.editor.value.commands.insertContent({ type: 'paragraph' })
      }
      return ctx.editor.value.commands.insertContent(insertContent)
    },
    handleDOMEvents: {
      keydown: (_view: EditorView, event: KeyboardEvent) => {
        if (!(event instanceof KeyboardEvent)) return false
        if (ctx.chatMode.value !== 'text_input') return false
        if (ctx.isBusy.value) return false
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          void chat.sendInlineMessage()
          return true
        }
        // Prevent backspace from deleting into locked nodes
        if (event.key === 'Backspace') {
          const { state } = _view
          const { from, to } = state.selection
          if (from !== to) return false // let filterTransaction handle selections
          const $pos = state.doc.resolve(from)
          // At start of paragraph with locked node before it
          if ($pos.parentOffset === 0 && ($pos.nodeBefore?.attrs?.locked ?? false)) {
            event.preventDefault()
            return true
          }
          // In empty paragraph that follows a locked node
          if ($pos.parent.textContent === '' && ($pos.nodeBefore?.attrs?.locked ?? false)) {
            event.preventDefault()
            return true
          }
        }
        return false
      },
      click: (_view: EditorView, event: MouseEvent) => {
        if (!(event instanceof MouseEvent)) {
          return false
        }

        const target = event.target
        if (!(target instanceof HTMLElement)) {
          return false
        }

        const link = target.closest('a')
        if (!(link instanceof HTMLAnchorElement)) {
          return false
        }

        const href = link.getAttribute('href')
        if (!href) {
          return true
        }

        if (!(event.ctrlKey || event.metaKey)) {
          return false
        }

        event.preventDefault()
        window.open(href, '_blank', 'noopener,noreferrer')
        return true
      },
    },
  }

  const onUpdate = ({ editor: instance }: { editor: Editor }) => {
    if (ctx.isApplyingExternalContent.value) {
      return
    }

    // Don't mark user-edited or auto-save during chat modes
    if (ctx.chatMode.value !== 'idle') {
      return
    }

    if (!ctx.hasUserEdited.value && !instance.isEmpty) {
      ctx.hasUserEdited.value = true
    }

    if (!ctx.isMigratingMath.value) {
      const textContent = instance.state.doc.textContent
      mathMigrationRegex.lastIndex = 0
      if (mathMigrationRegex.test(textContent)) {
        ctx.isMigratingMath.value = true
        migrateMathStrings(instance)
        ctx.isMigratingMath.value = false
      }
    }

    ctx.draft.value = instance.getMarkdown()
  }

  return { editorProps, onUpdate }
}

export type MarkdownEditorHandlers = ReturnType<typeof createMarkdownEditorHandlers>
