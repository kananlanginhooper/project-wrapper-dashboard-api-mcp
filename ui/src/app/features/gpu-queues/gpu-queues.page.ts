import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatTableModule } from '@angular/material/table';
import { StackTable } from '../../../for-apps/stack-table';
import { EmptyState, StatTile, StatusPill, Tone } from '../../../for-apps/status';
import { TapTooltip } from '../../../for-apps/tap-tooltip';
import { GpuClaim, GpuDepth, GpuQueues } from '../../core/models';
import { TabsService } from '../../core/tabs.service';

const POLL_MS = 10_000;
const QUEUES = ['priority', 'standard', 'backup'] as const;
const QUEUE_NOTE: Record<string, string> = {
  priority: 'The reservation holder’s work. Always first.',
  standard: 'Everyone else’s normal work: dashboard tab order, then level.',
  backup: 'Low-return work that runs only when nothing else fits.',
};
/** A worker that hasn't synced for this long shows as offline. */
const STALE_S = 120;

interface Row {
  queue: string;
  model: string;
  priority: number;
  ready: number;
  running: number;
  paused: number;
  oldest: string | null; // oldest waiting item
}

type Ts = string | null | undefined;

/** GPU queues, built into the wrapper (a route, not an iframe): what each GPU has loaded and what's waiting in the
 *  priority, standard and backup queues, read from the run broker through api/gpu-queues every 10 s while the page is
 *  visible. Read-only: pausing, cancelling and reprioritizing stay with the submitters (Server Services,
 *  docs/work-queues.md). */
@Component({
  selector: 'app-gpu-queues-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatTableModule, StackTable, StatTile, StatusPill, EmptyState, TapTooltip],
  template: `
    <header>
      <h1>GPU queues</h1>
      <span class="muted">{{ updated() }}</span>
    </header>

    @if (data(); as d) {
      @if (!d.configured) {
        <app-empty-state
          icon="memory"
          message="No run broker is set. Put its status URL in GPU_STATUS_URL in the wrapper's .env."
        />
      } @else if (d.error) {
        <app-empty-state icon="cloud_off" [message]="d.error" />
      } @else {
        @if (d.reservation; as r) {
          <p class="reservation">
            <app-pill tone="warn">reserved</app-pill>
            <span
              >Priority slot: <b>{{ r.holder || 'unnamed' }}</b> until {{ when(r.until) }}.
              {{
                r.mode === 'exclusive'
                  ? 'Nothing else runs until then.'
                  : 'Other work fills a GPU after 30 s with no priority work.'
              }}</span
            >
          </p>
        }

        <h2>GPUs</h2>
        <!-- the shared tile classes, not <app-stat-tile>: a model name needs a smaller value line than a number -->
        <div class="app-tiles gpus">
          @for (g of d.gpus; track g.gpu) {
            @let c = claims().get(g.gpu);
            @if (c) {
              <!-- held outside the queue: the worker has unloaded Ollama and claims nothing -->
              <div class="app-tile" data-tone="warn">
                <span class="label">{{ g.gpu }}</span>
                <span class="value model" [title]="c.holder || c.id">{{
                  c.kind === 'vram' ? c.name || 'another process' : 'held'
                }}</span>
                <span class="hint">{{ claimHint(c) }}</span>
              </div>
            } @else {
              <div class="app-tile" [attr.data-tone]="gpuTone(g.model, g.last_seen) || null">
                <span class="label">{{ g.gpu }}</span>
                <span class="value model" [title]="g.model || ''">{{ g.model || 'idle' }}</span>
                <span class="hint">{{ gpuHint(g.model_since, g.ctx, g.last_seen) }}</span>
              </div>
            }
          } @empty {
            <app-empty-state message="No GPU worker has reported yet." />
          }
        </div>

        <h2>Queued work</h2>
        <div class="app-tiles">
          @for (q of totals(); track q.queue) {
            <app-stat-tile
              [label]="q.queue"
              [value]="q.ready"
              unit="waiting"
              [hint]="q.running + ' running · ' + q.paused + ' paused'"
              [tone]="q.running ? 'ok' : q.ready ? 'warn' : ''"
              [appTapTooltip]="q.note"
            />
          }
        </div>

        @if (studies().length) {
          <h3>Whose work</h3>
          <table mat-table appStackTable [dataSource]="studies()" class="depth">
            <ng-container matColumnDef="study">
              <th mat-header-cell *matHeaderCellDef>Study</th>
              <td mat-cell *matCellDef="let s" class="mono">{{ s.study }}</td>
            </ng-container>
            <ng-container matColumnDef="dashboard">
              <th mat-header-cell *matHeaderCellDef>Dashboard</th>
              <td mat-cell *matCellDef="let s">{{ dashboard(s.dashboard) }}</td>
            </ng-container>
            <ng-container matColumnDef="queue">
              <th mat-header-cell *matHeaderCellDef>Queue</th>
              <td mat-cell *matCellDef="let s">{{ s.queue }}</td>
            </ng-container>
            <ng-container matColumnDef="ready">
              <th mat-header-cell *matHeaderCellDef>Waiting</th>
              <td mat-cell *matCellDef="let s" class="num">{{ s.ready }}</td>
            </ng-container>
            <ng-container matColumnDef="running">
              <th mat-header-cell *matHeaderCellDef>Running</th>
              <td mat-cell *matCellDef="let s" class="num">
                @if (s.running) {
                  <app-pill tone="ok">{{ s.running }}</app-pill>
                } @else {
                  0
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="paused">
              <th mat-header-cell *matHeaderCellDef>Paused</th>
              <td mat-cell *matCellDef="let s" class="num">{{ s.paused }}</td>
            </ng-container>
            <ng-container matColumnDef="top">
              <th mat-header-cell *matHeaderCellDef>Top level</th>
              <td mat-cell *matCellDef="let s" class="num">{{ s.top_priority ?? '–' }}</td>
            </ng-container>
            <ng-container matColumnDef="oldest">
              <th mat-header-cell *matHeaderCellDef>Oldest waiting</th>
              <td mat-cell *matCellDef="let s">{{ s.oldest_ready ? ago(s.oldest_ready) : '–' }}</td>
            </ng-container>
            <ng-container matColumnDef="models">
              <th mat-header-cell *matHeaderCellDef>Models</th>
              <td mat-cell *matCellDef="let s" class="mono">{{ s.models?.join(', ') }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="studyCols"></tr>
            <tr mat-row *matRowDef="let s; columns: studyCols"></tr>
          </table>
        }

        @if (rows().length) {
          <h3>By model and level</h3>
          <table mat-table appStackTable [dataSource]="rows()" class="depth">
            <ng-container matColumnDef="queue">
              <th mat-header-cell *matHeaderCellDef>Queue</th>
              <td mat-cell *matCellDef="let r">{{ r.queue }}</td>
            </ng-container>
            <ng-container matColumnDef="model">
              <th mat-header-cell *matHeaderCellDef>Model or job</th>
              <td mat-cell *matCellDef="let r" class="mono">{{ r.model }}</td>
            </ng-container>
            <ng-container matColumnDef="priority">
              <th mat-header-cell *matHeaderCellDef>Level</th>
              <td mat-cell *matCellDef="let r" class="num">{{ r.priority }}</td>
            </ng-container>
            <ng-container matColumnDef="ready">
              <th mat-header-cell *matHeaderCellDef>Waiting</th>
              <td mat-cell *matCellDef="let r" class="num">{{ r.ready }}</td>
            </ng-container>
            <ng-container matColumnDef="running">
              <th mat-header-cell *matHeaderCellDef>Running</th>
              <td mat-cell *matCellDef="let r" class="num">
                @if (r.running) {
                  <app-pill tone="ok">{{ r.running }}</app-pill>
                } @else {
                  0
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="paused">
              <th mat-header-cell *matHeaderCellDef>Paused</th>
              <td mat-cell *matCellDef="let r" class="num">{{ r.paused }}</td>
            </ng-container>
            <ng-container matColumnDef="oldest">
              <th mat-header-cell *matHeaderCellDef>Oldest waiting</th>
              <td mat-cell *matCellDef="let r">{{ r.oldest ? ago(r.oldest) : '–' }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="cols"></tr>
            <tr mat-row *matRowDef="let r; columns: cols"></tr>
          </table>
        } @else {
          <app-empty-state icon="inbox" message="Nothing queued: all three queues are empty." />
        }
      }
    } @else {
      <p class="muted">Loading…</p>
    }
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
      overflow: auto;
      padding: var(--app-space-4);
      max-width: 1100px;
      margin: 0 auto;
    }
    header {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: var(--app-space-3);
    }
    h1 {
      margin: 0;
      font: var(--app-text-xl);
    }
    h2 {
      margin: var(--app-space-5) 0 var(--app-space-2);
      font: var(--app-text-lg);
    }
    .muted {
      color: var(--app-muted);
      font: var(--app-text-sm);
    }
    .reservation {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: var(--app-space-4) 0 0;
    }
    .gpus {
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    }
    .gpus .model {
      font: var(--app-text-lg);
      font-family: var(--app-font-mono);
    }
    h3 {
      margin: var(--app-space-4) 0 0;
      font: var(--app-text-md);
      font-weight: 600;
    }
    .depth {
      width: 100%;
      margin-top: var(--app-space-3);
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .mono {
      font-family: var(--app-font-mono);
    }
  `,
})
export class GpuQueuesPage {
  protected readonly cols = ['queue', 'model', 'priority', 'ready', 'running', 'paused', 'oldest'];
  protected readonly studyCols = [
    'study',
    'dashboard',
    'queue',
    'ready',
    'running',
    'paused',
    'top',
    'oldest',
    'models',
  ];
  protected readonly data = signal<GpuQueues | null>(null);
  private readonly tabs = inject(TabsService);
  protected readonly studies = computed(() => this.data()?.studies ?? []);
  /** Live claims by GPU (at most one each). */
  protected readonly claims = computed(
    () => new Map((this.data()?.claims ?? []).map((c) => [c.gpu, c] as const)),
  );
  private readonly fetchedAt = signal(0);
  private readonly now = signal(Date.now());

  /** One row per queue + model + level with its states side by side: queues in broker order, then highest level. */
  protected readonly rows = computed<Row[]>(() => {
    const by = new Map<string, Row>();
    for (const d of this.data()?.depth ?? []) {
      const key = `${d.queue}|${d.model}|${d.priority}`;
      const r = by.get(key) ?? {
        queue: d.queue,
        model: d.model,
        priority: d.priority,
        ready: 0,
        running: 0,
        paused: 0,
        oldest: null,
      };
      add(r, d);
      by.set(key, r);
    }
    const rank = (q: string) => (QUEUES as readonly string[]).indexOf(q);
    return [...by.values()].sort(
      (a, b) =>
        rank(a.queue) - rank(b.queue) || b.priority - a.priority || a.model.localeCompare(b.model),
    );
  });

  protected readonly totals = computed(() =>
    QUEUES.map((queue) => {
      const rs = this.rows().filter((r) => r.queue === queue);
      const sum = (k: 'ready' | 'running' | 'paused') => rs.reduce((s, r) => s + r[k], 0);
      return {
        queue,
        note: QUEUE_NOTE[queue],
        ready: sum('ready'),
        running: sum('running'),
        paused: sum('paused'),
      };
    }),
  );

  protected readonly updated = computed(() => {
    const t = this.fetchedAt();
    if (!t) return '';
    const s = Math.round((this.now() - t) / 1000);
    return `Updated ${s < 5 ? 'just now' : s + ' s ago'}`;
  });

  constructor() {
    const tick = () => {
      this.now.set(Date.now());
      if (document.visibilityState === 'visible') this.load();
    };
    const onVisible = () => document.visibilityState === 'visible' && tick();
    this.load();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  private async load(): Promise<void> {
    try {
      const r = await fetch('api/gpu-queues', { cache: 'no-store' }); // relative to <base href>
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.data.set((await r.json()) as GpuQueues);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      this.data.set({ configured: true, error: `wrapper API unreachable: ${why}` } as GpuQueues);
    }
    this.fetchedAt.set(Date.now());
    this.now.set(Date.now());
  }

  protected gpuHint(since: Ts, ctx: number | null | undefined, seen: Ts): string {
    if (this.stale(seen))
      return seen ? `worker offline, last seen ${this.ago(seen)}` : 'worker never seen';
    const parts: string[] = [];
    if (since) parts.push(`loaded ${this.ago(since)}`);
    if (ctx) parts.push(`${Math.round(ctx / 1024)}k context`);
    return parts.join(' · ');
  }

  /** Who holds a GPU outside the queue, since when and until when. */
  protected claimHint(c: GpuClaim): string {
    const since = c.at ? ` · since ${this.ago(new Date(c.at * 1000).toISOString())}` : '';
    if (c.kind === 'vram')
      return `${((c.mb ?? 0) / 1024).toFixed(1)} GB without a claim file${c.pid ? ` · pid ${c.pid}` : ''}${since}`;
    const until = c.until
      ? ` · until ${this.when(/^\d+(\.\d+)?$/.test(c.until) ? new Date(+c.until * 1000).toISOString() : c.until)}`
      : '';
    return `${c.holder || c.id}${since}${until}`;
  }

  /** A dashboard id as its tab title. */
  protected dashboard(id: string | null | undefined): string {
    return id ? (this.tabs.byId(id)?.title ?? id) : '–';
  }

  protected gpuTone(model: Ts, seen: Ts): Tone {
    if (this.stale(seen)) return 'bad';
    return model ? 'ok' : '';
  }

  /** "3 min ago" from a broker timestamp. */
  protected ago(ts: string): string {
    const s = Math.max(0, Math.round((this.now() - parseTs(ts)) / 1000));
    if (s < 60) return `${s} s ago`;
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 172_800) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86_400)} days ago`;
  }

  protected when(ts: string): string {
    return new Date(parseTs(ts)).toLocaleString([], {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  private stale(seen: Ts): boolean {
    return !seen || (this.now() - parseTs(seen)) / 1000 > STALE_S;
  }
}

function add(r: Row, d: GpuDepth): void {
  if (d.state === 'ready') {
    r.ready += d.n;
    if (d.oldest && (!r.oldest || parseTs(d.oldest) < parseTs(r.oldest))) r.oldest = d.oldest;
  } else if (d.state === 'claimed') r.running += d.n;
  else if (d.state === 'paused') r.paused += d.n;
}

/** A Postgres text timestamp ("2026-12-01 09:32:16.891810-05:00") or an ISO one, as epoch ms. */
function parseTs(ts: string): number {
  return Date.parse(ts.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
}
