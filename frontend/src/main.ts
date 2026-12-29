import { createApp } from 'vue';
import { createPinia } from 'pinia';
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate';
import App from './App.vue';
import router from './router';
import i18n from './i18n';
import { setAuthAdapter } from './stores/authStore';
import { setDataAdapter } from './stores/nodeStore';
import { loadAdapters } from './adapters';
import './style.css';
import './styles/transition.css';

// Browser bars can change the visible height even without a window resize.
// Keep the pre-keyboard height only while editing, never for a toolbar resize.
const viewport = window.visualViewport;
const touch = window.matchMedia('(pointer: coarse)');
const isCinemaMode = window.location.search.includes('cinema');
const rootStyle = document.documentElement.style;
let editingHeight = 0;
let editingWidth = 0;
let blurTimer: number | undefined;

function visibleHeight(): number {
  if (!viewport || viewport.scale !== 1) return window.innerHeight;
  return Math.min(window.innerHeight, viewport.height);
}

function editing(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLElement &&
    (el.matches('input, textarea') || el.isContentEditable);
}

function syncHeight(): void {
  if (isCinemaMode) return;
  if (editingHeight && (editingWidth !== window.innerWidth || !touch.matches)) {
    editingHeight = 0;
  }
  if (editingHeight) {
    rootStyle.setProperty('--app-height', `${editingHeight}px`);
    return;
  }
  rootStyle.removeProperty('--app-height');
  rootStyle.setProperty('--visible-height', `${visibleHeight()}px`);
}

document.addEventListener('focusin', () => {
  if (!touch.matches || isCinemaMode || !editing()) return;
  window.clearTimeout(blurTimer);
  if (!editingHeight) {
    editingHeight = visibleHeight();
    editingWidth = window.innerWidth;
  }
  syncHeight();
});

document.addEventListener('focusout', () => {
  if (!editingHeight) return;
  blurTimer = window.setTimeout(() => {
    if (editing()) return;
    editingHeight = 0;
    syncHeight();
  }, 300);
});

syncHeight();
window.addEventListener('resize', syncHeight);
window.addEventListener('pageshow', syncHeight);
viewport?.addEventListener('resize', syncHeight);

// VirtualKeyboard API (Chrome/Edge) — tell browser to overlay
if ('virtualKeyboard' in navigator) {
  (navigator as { virtualKeyboard?: { overlaysContent: boolean } }).virtualKeyboard!.overlaysContent = true;
}

// ── Left-edge swipe guard ──────────────────────────────────────────
// Block browser swipe-back navigation triggered by left-edge gestures.
// Three-layer defense: CSS touch-action (layer 1), this touch interceptor
// (layer 2), and the History trap below (layer 3).

let edgeTouchId: number | null = null;

document.addEventListener('touchstart', (e: TouchEvent) => {
  const t = e.changedTouches[0];
  if (!t) return;
  if (t.clientX <= 20) {
    edgeTouchId = t.identifier;
  }
}, { passive: true });

document.addEventListener('touchmove', (e: TouchEvent) => {
  if (edgeTouchId === null) return;
  const t = Array.from(e.changedTouches).find(t => t.identifier === edgeTouchId);
  if (t && t.clientX > 40) {
    e.preventDefault();
  }
}, { passive: false });

document.addEventListener('touchend', (e: TouchEvent) => {
  if (edgeTouchId === null) return;
  if (Array.from(e.changedTouches).some(t => t.identifier === edgeTouchId)) {
    edgeTouchId = null;
  }
});

document.addEventListener('touchcancel', () => {
  edgeTouchId = null;
});

// ── History trap ────────────────────────────────────────────────────
// Block browser swipe-back navigation at the history level.
//
// How it works:
// 1. Maintain extra history entries ahead of the current position via
//    location.hash = '_N' so the browser can never navigate "back" out
//    of the app. Hash-based entries block swipe-back on ALL mobile
//    browsers (unlike pushState which some WebViews ignore).
// 2. Immediately clean the URL bar with history.replaceState so the
//    user never sees #_N.
// 3. Each location.hash = assignment queues a hashchange event.
//    pendingInternal tracks how many are our own — when those events
//    fire we consume them silently. Without this guard each hashchange
//    would call hashGuard again, creating an infinite cascade.
// 4. Real browser back-navigation fires popstate (hash may not change
//    since replaceState stripped it). We listen for popstate to push
//    fresh entries and re-block the stack.

let hashSeq = 0;
let pendingInternal = 0;

function hashGuard() {
  pendingInternal++;
  hashSeq++;
  window.location.hash = `_${hashSeq}`;
}

// Seed: create initial history entries so the stack never bottoms out
hashGuard();
hashGuard();

// Consume hashchange events triggered by our own location.hash assignments.
// When the last of our events fires, clear the hash with location.hash = ''
// (pre-incrementing pendingInternal so the resulting hashchange is consumed).
window.addEventListener('hashchange', () => {
  if (pendingInternal > 0) {
    pendingInternal--;
    if (pendingInternal === 0) {
      // All our entries processed — clear visible hash
      pendingInternal = 1;
      window.location.hash = '';
    }
    return;
  }
  // Real browser back-navigation: push more guards to re-block
  hashGuard();
  hashGuard();
});

// Real browser back navigation — push more entries to re-block
window.addEventListener('popstate', () => {
  if (pendingInternal > 0) return;
  hashGuard();
  hashGuard();
});

// Final fallback: if the browser still tries to unload, block it.
// Modern Chrome (116+) ignores preventDefault without returnValue,
// but older browsers and some WebViews still respect this.
window.addEventListener('beforeunload', (e) => {
  e.preventDefault();
  e.returnValue = '';
});

// ── App bootstrap ────────────────────────────────────────────────────

const app = createApp(App);
const pinia = createPinia();

pinia.use(piniaPluginPersistedstate);

app.use(pinia);
app.use(i18n);

async function bootstrap(): Promise<void> {
  const { data, auth } = await loadAdapters();

  setAuthAdapter(auth);
  setDataAdapter(data);
  app.use(router);
  app.mount('#app');
}

bootstrap();
