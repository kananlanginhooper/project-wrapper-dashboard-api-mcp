import { Injectable, computed, signal } from '@angular/core';
import { Tab, TabList } from './models';

const POLL_MS = 30_000;

/** Pages built into the wrapper itself (a route, not an iframe), shown after the dashboards. `url` is relative to the
 *  wrapper's <base href>, for "open on its own". */
const BUILT_IN: Tab[] = [
  {
    id: 'gpu-queues',
    title: 'GPU queues',
    url: 'gpu-queues',
    order: 100_000,
    description: 'What each GPU has loaded and what is queued for it',
    icon: 'memory',
  },
];

/** The tab list, re-read every 30 s and when the window regains focus, so a new dashboard appears without a reload. */
@Injectable({ providedIn: 'root' })
export class TabsService {
  readonly tabs = signal<Tab[]>([]);
  readonly loaded = signal(false);
  readonly error = signal('');
  /** What the nav shows: the dashboards, then the built-in pages. */
  readonly all = computed(() => [
    ...this.tabs(),
    ...BUILT_IN.filter((b) => !this.tabs().some((t) => t.id === b.id)),
  ]);

  constructor() {
    this.load();
    setInterval(() => this.load(), POLL_MS);
    window.addEventListener('focus', () => this.load());
  }

  async load(): Promise<void> {
    try {
      const r = await fetch('api/tabs', { cache: 'no-store' }); // relative to <base href>, so a path prefix just works
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const list = (await r.json()) as TabList;
      const next = list.tabs ?? [];
      // the tab table is unreachable: keep the tabs we have and say so, instead of emptying the nav
      if (!next.length && list.problems?.length && this.tabs().length)
        throw new Error(list.problems[0]);
      // keep the old array when nothing changed, so iframes aren't reloaded on every poll
      if (JSON.stringify(next) !== JSON.stringify(this.tabs())) this.tabs.set(next);
      this.error.set('');
    } catch (e) {
      this.error.set('tab list unreachable: ' + (e instanceof Error ? e.message : e));
    }
    this.loaded.set(true);
  }

  byId(id: string): Tab | undefined {
    return this.tabs().find((t) => t.id === id);
  }
}
