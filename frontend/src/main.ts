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

// ── Safe area detection ──────────────────────────────────────────────
// env(safe-area-inset-bottom) works on Safari/iOS and Chrome/Android
// but returns 0 on Firefox, Xiaomi browsers, and many WebViews.
// Measure it via JS so we can apply a fallback when the CSS env()
// doesn't deliver a real value.

function measureSafeAreaBottom(): number {
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;bottom:0;height:1px;' +
    'padding-bottom:env(safe-area-inset-bottom,0px);' +
    'pointer-events:none;z-index:-1;';
  document.body.appendChild(el);
  const val = parseFloat(getComputedStyle(el).paddingBottom) || 0;
  document.body.removeChild(el);
  return val;
}

// A narrow desktop window can have a large screen gap without a system bar.
const touchViewport = window.matchMedia('(pointer: coarse) and (max-width: 600px)');

function updateSafeBottom(): void {
  let bottom = measureSafeAreaBottom();
  if (!bottom && touchViewport.matches) {
    // Preserve the existing allowance on touch browsers with no reported inset.
    const gap = (window.screen?.height || 0) - window.innerHeight;
    bottom = Math.max(16, Math.min(48, Math.round(gap)));
  }
  document.documentElement.style.setProperty('--safe-bottom', `${bottom}px`);
}

updateSafeBottom();
touchViewport.addEventListener('change', updateSafeBottom);
window.addEventListener('orientationchange', updateSafeBottom);

// ── Keyboard-stable layout ──────────────────────────────────────────
// Strategy: detect keyboard appearance by the signature of a sudden
// height drop (>100px) without a significant width change (<50px).
// This works regardless of whether focusin or resize fires first —
// on phones focusin usually leads, on tablets resize often leads.

let preKeyboardHeight = window.innerHeight;
let keyboardActive = false;
// Track last known dimensions to detect sudden drops
let lastKnownFullHeight = window.innerHeight;
let lastKnownFullWidth = window.innerWidth;

function lockHeight(): void {
  document.documentElement.style.setProperty('--app-height', `${preKeyboardHeight}px`);
}

function unlockHeight(): void {
  document.documentElement.style.removeProperty('--app-height');
}

// Cinema demo mode: skip all keyboard height locking.
// The min-height: 100vh fallback in MainLayout.vue is sufficient.
const isCinemaMode = window.location.search.includes('cinema');

// Keyboard height locking is only needed on touch devices where a virtual
// keyboard can resize the viewport. On desktop, the same resize signature
// (height drop >100px, stable width) occurs during normal window resizing.
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;

// focusin serves as a confirmation signal — if the resize-based
// detection missed the keyboard (unusual tablet behavior), this
// catches it.  Does NOT re-capture preKeyboardHeight; resize handler
// already set it before the height dropped.
document.addEventListener('focusin', (e: Event) => {
  if (isCinemaMode || !isTouchDevice) return;
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (!keyboardActive) {
      keyboardActive = true;
      lockHeight();
    }
  }
});

// Restore after keyboard closes.  Delay and re-check so that
// tapping between two inputs doesn't briefly unlock the height.
document.addEventListener('focusout', () => {
  if (keyboardActive) {
    setTimeout(() => {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        return;
      }
      keyboardActive = false;
      unlockHeight();
    }, 300);
  }
});

// Primary keyboard detection: height drops >100px with stable width
// is the keyboard appearing.  Height recovering to near pre-keyboard
// level is the keyboard closing.
// Only active on touch devices; on desktop this pattern occurs during
// normal window resizing (dragging the bottom edge).
window.addEventListener('resize', () => {
  if (isCinemaMode || !isTouchDevice) return;

  const h = window.innerHeight;
  const w = window.innerWidth;

  if (keyboardActive) {
    // Height recovered? Keyboard closed (covers both dismissing the
    // keyboard and rotating the device while keyboard is open).
    if (h >= preKeyboardHeight - 50) {
      keyboardActive = false;
      unlockHeight();
      lastKnownFullHeight = h;
      lastKnownFullWidth = w;
    } else {
      lockHeight();
    }
  } else {
    const heightDrop = lastKnownFullHeight - h;
    const widthChange = Math.abs(lastKnownFullWidth - w);

    if (heightDrop > 100 && widthChange < 50) {
      // Keyboard appeared — lock to the last full height
      preKeyboardHeight = lastKnownFullHeight;
      keyboardActive = true;
      lockHeight();
    } else {
      // Update tracking, but skip gradual height decreases with stable
      // width: those are keyboard animation intermediate frames.  Only
      // update on rotation (large width change) or height increase.
      const isGradualDrop = heightDrop > 0 && heightDrop <= 100 && widthChange < 50;
      if (!isGradualDrop) {
        lastKnownFullHeight = h;
        lastKnownFullWidth = w;
        preKeyboardHeight = h;
      }
    }
  }
});

// visualViewport also fires when keyboard appears — same logic
window.visualViewport?.addEventListener('resize', () => {
  if (isCinemaMode || !isTouchDevice) return;
  if (keyboardActive) {
    lockHeight();
  }
});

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
