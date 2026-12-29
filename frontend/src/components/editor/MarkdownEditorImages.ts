import type { MarkdownEditorContext } from './MarkdownEditorContext'

class ImageNotice extends Error {}

export async function encodeImage(file: File) {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type) || file.size > 16 * 1024 ** 2)
    throw new ImageNotice('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error()
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const src = canvas.toDataURL('image/webp', 0.9)
    if (!src.startsWith('data:image/')) throw new Error()
    return src
  } finally {
    bitmap.close()
  }
}

export async function insertImages(ctx: MarkdownEditorContext, files: File[], position?: number) {
  const editor = ctx.editor.value
  const id = ctx.activeNode.value?.id
  if (!id || !editor?.isEditable || ctx.chatMode.value !== 'idle' || !files.length) return
  const { doc, selection } = editor.state
  const range = position ?? { from: selection.from, to: selection.to }
  try {
    let size = new TextEncoder().encode(ctx.draft.value).length
    const images = []
    for (const file of files) {
      const src = await encodeImage(file)
      size += src.length + 32
      if (size > 3000000) throw new ImageNotice('插图后正文超过 3 MB，请缩小图片或分到其他知识点')
      images.push({ type: 'image', attrs: { src, alt: '' } })
    }
    if (ctx.activeNode.value?.id !== id || editor !== ctx.editor.value || editor.isDestroyed ||
        !editor.isEditable || ctx.chatMode.value !== 'idle') return
    if (editor.state.doc !== doc) throw new ImageNotice('正文已变化，请重新插入图片')
    if (!editor.chain().focus().insertContentAt(range, images).run() || editor.state.doc === doc)
      throw new ImageNotice('请在普通正文段落中插入图片')
  } catch (error) {
    if (ctx.activeNode.value?.id === id)
      window.alert(error instanceof ImageNotice ? error.message : '无法读取图片，请换一张重试')
  }
}
