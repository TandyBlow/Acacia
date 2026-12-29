// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { parseMarkdownWithIntegrity } from './MarkdownEditorMarkdown'
import { createApp, h } from 'vue'
import { createMarkdownEditorEditor } from './MarkdownEditorEditor'
import { createMarkdownEditorHandlers } from './MarkdownEditorPaste'
import type { MarkdownEditorContext } from './MarkdownEditorContext'

function paste(plain: string, checkReload = false, rich = '') {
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
      types: rich ? ['text/plain', 'text/html'] : ['text/plain'],
      getData: (key: string) => key === 'text/plain' ? plain : key === 'text/html' ? rich : '',
    } })
    editor.view.dom.dispatchEvent(event)
    if (checkReload) {
      const saved = editor.getMarkdown()
      const result = parseMarkdownWithIntegrity(editor, saved)
      expect(result.integrity.issues).toEqual([])
      expect(result.doc?.content?.filter(node => node.type === 'blockMath')).toHaveLength(2)
      expect(result.doc?.content?.filter(node => node.type === 'table')).toHaveLength(2)
      expect(saved).toContain('牺牲剑士和法师召唤巨龙')
      expect(saved).not.toContain('chatgpt-mermaid')
    }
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

const style = String.raw`\#chatgpt-mermaid-\_r_d14\_{font-family:-apple-system-body;fill:rgb(249, 249, 247);}@keyframes edge-animation-frame{from{stroke-dashoffset:0;}}#chatgpt-mermaid-\_r_d14\_ .edge-animation-slow{stroke-dasharray:9,5!important;}#chatgpt-mermaid-\_r_d14\_ :root{--mermaid-font-family:-apple-system-body,ui-sans-serif,"Segoe UI";}`

it('pastes an excerpt of a ChatGPT answer with tables, escaped TeX and Mermaid labels', () => {
  const html = paste(String.raw`## 游戏王是什么？

[yugioh-card.com](https://www.yugioh-card.com/eu/wp-content/uploads/2022/07/EN-YS17-Beginner-Guide.pdf?utm_source=chatgpt.com#page=2)

| 卡牌    | 效果                        |
| ----- | ------------------------- |
| A 剑士  | 召唤成功时，从卡组中找到一张法师加入手牌      |
| B 法师  | 如果场上有剑士，可以免费召唤            |

\\[
\binom{10000}{40}\approx 1.13\times10^{112}
\\]

**YUGINU 希望让计算机主动探索这些可能性。**

### 让计算机理解卡牌之间的配合

${style}抽到魔法书获得剑士直接抽到剑士召唤剑士获得法师免费召唤法师牺牲剑士和法师召唤巨龙

### 评估不同卡组的表现

\\[
\binom{40}{5}=658008
\\]

| 表现     | 方案 A | 方案 B | 方案 C |
| ------ | ---- | ---- | ---- |
| 成功召唤巨龙 | 52%  | 68%  | 45%  |`, true)
  expect(html).toContain('<h2>游戏王是什么？</h2>')
  expect(html.match(/<table\b/g)).toHaveLength(2)
  expect(html.match(/data-type="block-math"/g)).toHaveLength(2)
  expect(html).toContain(String.raw`\binom{40}{5}=658008`)
  expect(html).toContain('chatgpt.com#page=2')
  expect(html).toContain('<strong>YUGINU')
  expect(html).toContain('抽到魔法书获得剑士')
  expect(html).toContain('牺牲剑士和法师召唤巨龙')
  expect(html).not.toContain('chatgpt-mermaid')
})

it('keeps fenced Mermaid styles and unrelated CSS literal', () => {
  const html = paste('\x60\x60\x60css\n' + style + '\n\x60\x60\x60\n\n#example{color:red;}')
  expect(html).toContain('chatgpt-mermaid')
  expect(html).toContain('#example{color:red;}')
})

it('pastes standalone flowcharts as editable Mermaid code', () => {
  const html = paste('flowchart TD\n  A[抽到魔法书] --> B[获得剑士]\n  B --> C[召唤剑士]')
  expect(html).toContain('language-mermaid')
  expect(html).toContain('B --&gt; C')
  expect(paste('直接抽到剑士召唤剑士')).not.toContain('language-mermaid')
})

it('drops surplus blank paragraphs while preserving code spacing', () => {
  const html = paste('\n\n正文\n\n  \n\n下一段\n\n\n\x60\x60\x60mermaid\nflowchart LR\n\nA-->B\n\x60\x60\x60\n\n尾段\n\n')
  expect(html).toContain('<p>正文</p><p>下一段</p>')
  expect(html).toContain('flowchart LR\n\nA')
  expect(html).not.toContain('<p></p>')
  expect(html).toContain('<p>尾段</p>')
})

it('recovers explicit HTML diagram source without discarding adjacent prose', () => {
  const rich = '<pre><code class="language-mermaid">flowchart LR\nA--&gt;B</code></pre>'
  expect(paste(style + 'AB', false, rich)).toContain('language-mermaid')
  expect(paste('正文', false, rich)).toContain('正文')
})
