import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WIDGET_ORDER,
  defaultDashboardLayout,
  loadDashboardLayout,
  moveWidgetInOrder,
  normalizeDashboardLayout,
  saveDashboardLayout,
  toggleWidgetVisibility,
} from './dashboard-layout';

function installMemoryStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  vi.stubGlobal('localStorage', storage);
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

describe('dashboard-layout', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('returns canonical defaults when storage is empty or malformed', () => {
    expect(loadDashboardLayout('user-1', 'org-1')).toEqual(defaultDashboardLayout());
    window.localStorage.setItem('curatix.dashboard.layout.v1:user-1:org-1', '{invalid');
    expect(loadDashboardLayout('user-1', 'org-1')).toEqual(defaultDashboardLayout());
  });

  it('persists layout independently per user and organization', () => {
    let prefs = defaultDashboardLayout();
    prefs = toggleWidgetVisibility(prefs, 'finance');
    prefs = { ...prefs, order: moveWidgetInOrder(prefs.order, 'operations', 'up') };

    saveDashboardLayout('user-a', 'org-1', prefs);

    const loadedA = loadDashboardLayout('user-a', 'org-1');
    const loadedB = loadDashboardLayout('user-b', 'org-1');

    expect(loadedA.hidden).toEqual(['finance']);
    expect(loadedA.order.indexOf('operations')).toBe(
      DEFAULT_WIDGET_ORDER.indexOf('operations') - 1,
    );
    expect(loadedB).toEqual(defaultDashboardLayout());
  });

  it('normalizes stale/unknown IDs and restores missing widgets', () => {
    const normalized = normalizeDashboardLayout({
      order: ['recent_activity', 'unknown_widget' as never],
      hidden: ['overview', 'bogus' as never],
    });
    expect(normalized.order[0]).toBe('recent_activity');
    expect(normalized.order).toHaveLength(DEFAULT_WIDGET_ORDER.length);
    expect(normalized.hidden).toEqual(['overview']);
  });
});
