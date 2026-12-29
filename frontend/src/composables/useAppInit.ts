import { computed, onMounted, onBeforeUnmount, provide, watch } from 'vue';
import { useAuthStore } from '../stores/authStore';
import { useNodeStore } from '../stores/nodeStore';
import { useStyleStore } from '../stores/styleStore';
import { preloadSkeleton } from './useTreeSkeleton';
import { useKnobDispatch } from './useKnobDispatch';
import type { MainLayoutState } from './useMainLayoutState';

const locationKey = 'acacia:reload:v1';

function takeLocation() {
  try {
    const data = sessionStorage.getItem(locationKey);
    sessionStorage.removeItem(locationKey);
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (!data || navigation?.type !== 'reload') return;
    const value = JSON.parse(data);
    if (typeof value?.user !== 'string') return;
    if (value.node !== null && (typeof value.node !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(value.node))) return;
    return {
      user: value.user as string,
      node: value.node as string | null,
      page: typeof value.page === 'string' ? value.page as string : undefined,
      nav: value.nav === true,
      top: Number.isFinite(value.top) ? value.top as number : 0,
    };
  } catch { return; }
}

export function useAppInit(layout: MainLayoutState) {
  const authStore = useAuthStore();
  const nodeStore = useNodeStore();
  const styleStore = useStyleStore();

  const isBusy = computed(() => nodeStore.isBusy || authStore.isBusy);
  provide('isBusy', isBusy);

  const { compactMode, isCompactLayout } = useKnobDispatch();
  const editorScroll = () => layout.contentAreaRef.value?.querySelector<HTMLElement>('.editor-root .activity-scroll');
  const cinema = window.location.search.includes('cinema');
  let resume = cinema ? undefined : takeLocation();

  function rememberLocation() {
    if (cinema) return;
    try {
      sessionStorage.removeItem(locationKey);
      if (!authStore.user) return;
      if (layout.initialRender.value) {
        if (resume?.user === authStore.user.id) sessionStorage.setItem(locationKey, JSON.stringify(resume));
        return;
      }
      sessionStorage.setItem(locationKey, JSON.stringify({
        user: authStore.user.id,
        node: nodeStore.currentNodeId,
        page: nodeStore.isTreeOverviewState ? 'tree_overview'
          : nodeStore.isDailyQuizState ? 'daily_quiz'
          : nodeStore.isOfficialContentState ? nodeStore.officialNodeContent?.id : undefined,
        nav: isCompactLayout.value && compactMode.value === 'nav',
        top: editorScroll()?.scrollTop ?? 0,
      }));
    } catch { /* Storage may be disabled. */ }
  }

  onMounted(async () => {
    window.addEventListener('pagehide', rememberLocation);
    await authStore.initialize();
    if (!authStore.isAuthenticated) styleStore.applyTheme();
  });
  onBeforeUnmount(() => window.removeEventListener('pagehide', rememberLocation));

  watch(
    () => authStore.initialized ? authStore.user?.id ?? null : undefined,
    async (user, previous) => {
      if (user === undefined) return;
      if (!user) {
        resume = undefined;
        if (previous) styleStore.reset();
        return;
      }
      if (resume?.user !== user) resume = undefined;
      await nodeStore.initialize(resume?.node ?? undefined);
      if (authStore.user?.id !== user) return;
      nodeStore.checkDailyQuizStatus();
      preloadSkeleton();
      styleStore.fetchStyle(user);
    },
    { immediate: true },
  );

  watch(
    () => !layout.initialRender.value && !layout.contentAnimating.value,
    (ready) => {
      if (!ready || !resume) return;
      const saved = resume;
      resume = undefined;
      if (saved.user !== authStore.user?.id || saved.node !== nodeStore.currentNodeId) return;
      const page = nodeStore.officialNodes.find(item => item.visible && item.id === saved.page);
      if (page) {
        page.action();
        return;
      }
      const scroll = editorScroll();
      if (scroll) scroll.scrollTop = saved.top;
      if (saved.nav && isCompactLayout.value) compactMode.value = 'nav';
    },
    { flush: 'post' },
  );

  return { isBusy };
}