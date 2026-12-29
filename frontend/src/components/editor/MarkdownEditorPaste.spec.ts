// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { createApp, h } from 'vue'
import { createMarkdownEditorEditor } from './MarkdownEditorEditor'
import { createMarkdownEditorHandlers } from './MarkdownEditorPaste'
import type { MarkdownEditorContext } from './MarkdownEditorContext'

function paste(plain: string) {
  const ctx = {
    chatMode: { value: 'idle' }, isApplyingExternalContent: { value: false },
    isMigratingMath: { value: false }, hasUserEdited: { value: false }, draft: { value: '' },
  } as unknown as MarkdownEditorContext
  const app = createApp({
    setup() {
      createMarkdownEditorEditor(ctx, createMarkdownEditorHandlers(ctx, { sendInlineMessage: async () => {} }))
      return () => h('div')
    },
  })
  app.mount(document.createElement('div'))
  try {
    const editor = ctx.editor.value!
    const event = new Event('paste', { cancelable: true, bubbles: true })
    Object.defineProperty(event, 'clipboardData', { value: {
      types: ['text/plain'], getData: (key: string) => key === 'text/plain' ? plain : '',
    } })
    editor.view.dom.dispatchEvent(event)
    return editor.getHTML()
  } finally {
    app.unmount()
  }
}

it('renders copied headings, emphasis and TeX delimiters together', () => {
  const html = paste('## 标题\n\n**公式** \\(x^2\\)\n\n\\[\ny=2\n\\]')
  expect(html).toContain('<h2>标题</h2>')
  expect(html).toContain('<strong>公式</strong>')
  expect(html).toContain('data-type="inline-math"')
  expect(html).toContain('data-type="block-math"')
})

it('keeps code literal', () => {
  const html = paste('`\\(x\\)`\n\n```txt\n\\[y\\]\n```')
  expect(html).toContain('\\(x\\)')
  expect(html).toContain('\\[y\\]')
})

it('preserves the raw failing paragraph and renders adjacent blocks', () => {
  const html = paste('## 标题\n\n\\[unclosed\n\n**总结**')
  expect(html).toContain('<h2>标题</h2>')
  expect(html).toContain('\\[unclosed')
  expect(html).toContain('<strong>总结</strong>')
})
