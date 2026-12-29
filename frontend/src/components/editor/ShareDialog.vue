<template>
  <dialog ref="panel" aria-labelledby="share-title" @close="emit('close')">
    <h3 id="share-title">分享 · {{ name }}</h3>
    <p>任何获得链接的人都能阅读此知识点的标题和正文，包括内嵌图片。后续修改需手动更新分享。</p>
    <template v-if="url">
      <input aria-label="分享链接" readonly :value="url" @focus="selectLink" />
      <button @click="copy">{{ copied ? '已复制' : '复制链接' }}</button>
      <button :disabled="busy" @click="request('DELETE')">取消分享</button>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
    <footer>
      <button :disabled="busy" @click="panel?.close()">关闭</button>
      <button v-if="ready" class="primary" :disabled="busy" @click="request('POST')">
        {{ url ? '更新分享' : '创建公开链接' }}
      </button>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { config } from '../../config'
import { ApiError, apiFetch } from '../../utils/api'

const props = defineProps<{ id: string; name: string; content: string; blocked: boolean }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement>()
const url = ref('')
const busy = ref(false)
const ready = ref(false)
const copied = ref(false)
const message = ref('')
function selectLink(event: Event) {
  (event.target as HTMLInputElement).select()
}
async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    copied.value = true
  } catch {
    message.value = '请选中链接手动复制'
  }
}
async function request(method: 'GET' | 'POST' | 'DELETE') {
  if (busy.value) return
  if (method === 'POST' && props.blocked) {
    message.value = '请等正文保存完成并处理保存冲突后重试'
    return
  }
  busy.value = true
  message.value = ''
  copied.value = false
  try {
    const result = await apiFetch<{ token: string | null } | undefined>(
      '/nodes/' + encodeURIComponent(props.id) + '/share', {
        method,
        body: method === 'POST' ? JSON.stringify({ name: props.name, content: props.content }) : undefined,
        cache: 'no-store',
      })
    url.value = result?.token
      ? new URL(config.backendUrl + '/shared/' + result.token, location.origin).href : ''
    ready.value = true
    if (method === 'DELETE') message.value = '原链接已失效'
    if (method === 'POST') message.value = '已公开当前版本'
  } catch (error) {
    message.value = error instanceof ApiError && error.status === 409
      ? '正文或标题与服务器版本不同，请确认保存后重试'
      : '分享请求失败，请稍后重新打开查看状态'
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  panel.value?.showModal()
  void request('GET')
})
</script>

<style scoped>
dialog { width: min(380px, 80vw); padding: 22px; border: 0; border-radius: 18px;
  background: #f7faf9; color: #243e39; overflow-wrap: anywhere; }
dialog::backdrop { background: #112b354d; }
h3 { margin: 0; }
p { font-size: 14px; line-height: 1.65; }
input { width: 100%; padding: 9px; box-sizing: border-box; margin-bottom: 10px;
  border: 1px solid #bacbc6; border-radius: 8px; }
button { padding: 9px 13px; background: #e4eeeb; border: 0; border-radius: 9px; color: inherit; cursor: pointer; }
button + button { margin-left: 8px; }
button:disabled { opacity: .55; }
footer { text-align: right; margin-top: 20px; }
.primary { background: #306d61; color: white; }
</style>
