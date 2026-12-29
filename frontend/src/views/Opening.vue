<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, nextTick } from 'vue'
import { useAuthStore } from '../stores/authStore'
import { useStyleStore } from '../stores/styleStore'

const body = document.body
const auth = useAuthStore()
const style = useStyleStore()
const fill = ref<HTMLElement>()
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

// The gradient stays at viewport size. Reveal completed work after the plates leave.
let height = 0
let previous = 0
let resolveFill: (() => void) | undefined
function update(now: number) {
  if (now - started >= 1080 && fill.value) {
    const goal = ready.value ? 100 : !auth.initialized ? 20 : !style.loaded ? 45 : 80
    const step = Math.min(40, now - (previous || now)) / 4.5
    height = Math.max(height, Math.min(goal, height + step))
    fill.value.style.clipPath = 'inset(' + (100 - height) + '% 0 0)'
    previous = now
    if (height === 100) {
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
  <div class="opening" aria-hidden="true">
    <div ref="fill" class="fill" :style="{ backgroundImage: (ready || style.loaded) ? body.style.backgroundImage : undefined }" />
    <div v-for="s in slots" :key="s.id" class="well"
      :class="{ vertical: s.id.includes('breadcrumbs'), right: s.id === '.content-inset', knob: s.id === '.knob-well' }"
      :style="{ left:s.x+'px', top:s.y+'px', width:s.w+'px', height:s.h+'px', borderRadius:s.r+'px' }">
      <svg width="100%" height="100%">
        <rect x="1" y="1" :width="s.w-2" :height="s.h-2" :rx="s.r-1" pathLength="1" />
      </svg>
      <div class="plate" />
    </div>
  </div>
</template>

<style scoped>
.opening, .fill { position: fixed; inset: 0; background: white }
.opening { z-index: 10000 }
.fill {
  background: linear-gradient(#fff, #eefaff 20%, #bfefff 55%, #6cf);
  clip-path: inset(100% 0 0);
}
.well { position: absolute; overflow: hidden; animation: press 300ms 430ms both }
rect {
  stroke: #aab7c3; fill: none; stroke-width: 1.4; stroke-linecap: round;
  stroke-dasharray: 1; animation: trace 430ms ease-in-out both, soften 300ms 430ms both;
}
.plate {
  position: absolute; inset: 0; background: white; border-radius: inherit;
  animation: sink 300ms 430ms both, leave 270ms 810ms ease-in-out both;
}
.vertical { --exit: translateY(-101%) }
.right { --exit: translateX(101%) }
.knob { --exit: translateY(101%) }
@keyframes trace { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
@keyframes soften { to { opacity: .25 } }
@keyframes press { to { box-shadow: inset 5px 6px 13px #35496438, inset -3px -3px 9px #fff9 } }
@keyframes sink {
  from { inset: 2px }
  to { inset: 6px; background: linear-gradient(145deg,#eef1f5,#fff 65%);
    box-shadow: inset 2px 3px 6px #50668024, 1px 2px 4px #50668030 }
}
@keyframes leave { to { transform: var(--exit, translateX(-101%)) } }
@media (prefers-reduced-motion: reduce) {
  .well, rect, .plate { animation: none }
  .plate { display: none }
}
</style>
