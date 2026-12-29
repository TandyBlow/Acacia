import mermaidUrl from 'mermaid/dist/mermaid.min.js?url'

// Run diagram code in an opaque origin. Only the local renderer can load;
// diagram text never becomes part of the HTML or of the editable document.
export function mermaidPreview(shell: HTMLElement) {
  let frame: HTMLIFrameElement | undefined
  let timer: number | undefined
  let previous = ''

  function resize(event: MessageEvent) {
    if (!frame || event.source !== frame.contentWindow) return
    const height = event.data?.acaciaDiagramHeight
    if (Number.isFinite(height)) frame.height = String(Math.min(1200, Math.max(48, height)))
  }

  function clear() {
    window.clearTimeout(timer)
    window.removeEventListener('message', resize)
    frame?.remove()
    frame = undefined
  }

  function update(language: unknown, text: string) {
    const source = String(language).toLowerCase() === 'mermaid' ? text.trim() : ''
    if (source === previous) return
    previous = source
    clear()
    if (!source) return
    timer = window.setTimeout(() => {
      const url = new URL(mermaidUrl, document.baseURI).href
      const nonce = crypto.getRandomValues(new Uint32Array(4)).join('')
      const preview = document.createElement('iframe')
      frame = preview
      preview.title = 'Mermaid 流程图预览'
      preview.contentEditable = 'false'
      preview.sandbox.add('allow-scripts')
      preview.style.cssText = 'display:block;width:100%;border:0;background:white;border-radius:8px'
      preview.srcdoc = `<!doctype html><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'">
        <style>body{margin:0;padding:10px;text-align:center;font:14px sans-serif}svg{max-width:100%;height:auto}</style>
        <body><main>正在绘图…</main>
        <script nonce="${nonce}" src="${url}"></script>
        <script nonce="${nonce}">
        const out = document.querySelector('main')
        new ResizeObserver(() => parent.postMessage({acaciaDiagramHeight:document.body.offsetHeight}, '*')).observe(document.body)
        addEventListener('message', async event => {
          if (event.source !== parent || typeof event.data !== 'string') return
          try {
            if (!window.mermaid) { out.textContent = '绘图组件加载失败，源码已保留'; return }
            mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true})
            const result = await mermaid.render('diagram', event.data)
            out.innerHTML = result.svg
          } catch {
            out.textContent = '无法绘图，请检查下方 Mermaid 源码'
          }
        }, {once:true})
        </script>`
      preview.onload = () => preview.contentWindow?.postMessage(source, '*')
      window.addEventListener('message', resize)
      shell.prepend(preview)
    }, 300)
  }
  return { update, destroy: clear }
}
