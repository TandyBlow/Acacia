<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, nextTick } from 'vue'
import { useAuthStore } from '../stores/authStore'
import { useStyleStore } from '../stores/styleStore'

const body = document.body
const auth = useAuthStore()
const style = useStyleStore()
const fill = ref<HTMLElement>()
const opening = ref<HTMLElement>()
const ready = ref(false)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const slots = ref<Array<{ id: string, x: number, y: number, w: number, h: number, r: number }>>([])
const selectors = ['.logo-area .inset-shell', '.breadcrumbs-area .inset-shell',
  '.merged-shell', '.navigation-shell', '.content-inset', '.knob-well']

function measure() {
  const layout = document.querySelector('.layout')
  if (!layout) return
  const mixed = layout.classList.contains('compact-mixed')
  const seen = new Set<string>()
  slots.value = selectors.flatMap(id => {
    if (mixed && (id === '.navigation-shell' || id === '.content-inset')) return []
    const el = layout.querySelector<HTMLElement>(id)
    if (!el || getComputedStyle(el).visibility === 'hidden') return []
    const { x, y, width: w, height: h } = el.getBoundingClientRect()
    const key = [x,y,w,h].map(Math.round).join(',')
    if (!w || !h || seen.has(key)) return []
    seen.add(key)
    const r = id === '.knob-well' ? w / 2 : 24 * w / el.offsetWidth
    return [{ id, x, y, w, h, r }]
  })
}

let observer: ResizeObserver | undefined
let frame = 0
let started = 0
let disposed = false
onMounted(() => {
  measure()
  started = performance.now()
  observer = new ResizeObserver(measure)
  document.querySelectorAll('.layout,' + selectors.join(',')).forEach(el => observer?.observe(el))
  if (!reduced) frame = requestAnimationFrame(update)
})
onBeforeUnmount(() => {
  disposed = true
  observer?.disconnect()
  cancelAnimationFrame(frame)
})

// Scale the entire gradient from its bottom edge. Ease each new target independently.
let height = 0
let from = 0
let target = 0
let segmentStart = 0
let resolveFill: (() => void) | undefined
function update(now: number) {
  if (now - started >= 1080 && fill.value) {
    const goal = ready.value ? 100 : !auth.initialized ? 20 : !style.loaded ? 45 : 80
    if (goal > target) {
      from = height
      target = goal
      segmentStart = now
    }
    const t = Math.min(1, (now - segmentStart) / (220 + 3 * (target - from)))
    height = from + (target - from) * t * t * (3 - 2 * t)
    fill.value.style.transform = 'scaleY(' + height / 100 + ')'
    opening.value?.style.setProperty('--filled', height + '%')
    if (target === 100 && t === 1) {
      resolveFill?.()
      return
    }
  }
  frame = requestAnimationFrame(update)
}

async function finish() {
  if (reduced || disposed) return
  await new Promise<void>(resolve => {
    resolveFill = resolve
    ready.value = true
  })
  await nextTick()
}
onBeforeUnmount(() => resolveFill?.())
defineExpose({ finish })
</script>

<template>
  <div class="paper" aria-hidden="true">
    <div ref="fill" class="fill" :style="{ backgroundImage: (ready || style.loaded) ? body.style.backgroundImage : undefined }" />
  </div>
  <div ref="opening" class="opening" aria-hidden="true">
    <div v-for="s in slots" :key="s.id" class="well"
      :class="{ vertical: s.id.includes('breadcrumbs'), right: s.id === '.content-inset', knob: s.id === '.knob-well' }"
      :style="{ left:s.x+'px', top:s.y+'px', width:s.w+'px', height:s.h+'px', borderRadius:s.r+'px' }">
      <div class="plate" />
    </div>
  </div>
</template>

<style scoped>
.paper, .opening, .fill { position: fixed; inset: 0 }
.paper { background: white; z-index: 0 }
.opening { z-index: 10000; animation: scan 430ms ease-in-out backwards }
.opening::before {
  content: ''; position: absolute; inset: 0 0 var(--filled, 0%) 0;
  -webkit-backdrop-filter: grayscale(1); backdrop-filter: grayscale(1);
}
.fill {
  background: linear-gradient(#fff, #eefaff 20%, #bfefff 55%, #6cf);
  transform-origin: bottom;
  transform: scaleY(0);
}
.well { position: absolute; overflow: hidden }
.plate {
  position: absolute;
  border: 1px solid rgba(109, 138, 255, .34);
  border-radius: inherit;
  animation: sink 300ms 430ms both, leave 270ms 810ms ease-in-out both;
}
.vertical { --exit: translateY(-120%) }
.right { --exit: translateX(120%) }
.knob { --exit: translateY(120%) }
@keyframes scan {
  from { clip-path: inset(100% 0 0) }
  to { clip-path: inset(0) }
}
@keyframes sink {
  from { inset: 0; border-color: #aab7c3 }
  to { inset: 6px }
}
@keyframes leave {
  to { transform: var(--exit, translateX(-120%)); visibility: hidden }
}
@media (prefers-reduced-motion: reduce) {
  .opening { display: none }
}
</style>
