/** Archived rated leagues and repeatable, controlled random-opponent benchmarks. */

import { POLICY_IDS, POLICY_LABELS, exportModels, restoreTournament } from '../ai/index.ts';
import type {
  ArchivedTournament,
  PolicyId,
  RandomBenchmarkOptions,
  RandomBenchmarkResult,
  RandomBenchmarkRow,
  TournamentResult,
} from '../ai/index.ts';
import { MODULE_IDS, MODULE_INFO } from '../engine/index.ts';
import type { ModuleId } from '../engine/index.ts';
import type { AppContext, View } from './context.ts';
import { createWorker } from './context.ts';
import {
  downloadJson,
  element,
  errorMessage,
  escapeHtml as e,
  number,
  pageUrl,
  pct,
} from './dom.ts';
import {
  baselineStandings,
  drawEloHistory,
  POLICY_COLORS,
  ratingHistoryMarkup,
  signed,
} from './evaluation-ui.ts';

type Scenario = 'base' | 'modules';

interface EvaluationArchive {
  league: TournamentResult;
  benchmark: RandomBenchmarkResult;
}

export class RankingsView implements View {
  private root: HTMLElement | null = null;
  private scenario: Scenario = 'base';
  private archives: Partial<Record<Scenario, EvaluationArchive>> = {};
  private loading = new Set<Scenario>();
  private archiveErrors: Partial<Record<Scenario, string>> = {};
  private options: RandomBenchmarkOptions = {
    policies: [...POLICY_IDS],
    gamesPerSeat: 20,
    players: 3,
    seed: 4203,
    modules: [],
    targetScore: 15,
    maxRounds: 35,
    rollout: { samples: 12, horizon: 10, candidateLimit: 5 },
  };
  private worker: Worker | null = null;
  private completed = 0;
  private total = 0;
  private rows: RandomBenchmarkRow[] = [];
  private result: RandomBenchmarkResult | null = null;
  private message = '';

  constructor(private readonly context: AppContext) {}

  show(root: HTMLElement): void {
    this.root = root;
    this.render();
    void this.loadArchive(this.scenario);
  }

  hide(): void {
    this.root = null;
  }

  resize(): void {
    this.draw();
  }

  private async loadArchive(scenario: Scenario): Promise<void> {
    if (this.archives[scenario] || this.loading.has(scenario)) return;
    this.loading.add(scenario);
    delete this.archiveErrors[scenario];
    this.refreshArchive();
    try {
      const [leagueResponse, benchmarkResponse] = await Promise.all([
        fetch(pageUrl(`examples/elo_${scenario}.json`)),
        fetch(pageUrl(`examples/random_benchmark_${scenario}.json`)),
      ]);
      if (!leagueResponse.ok || !benchmarkResponse.ok)
        throw new Error('The archived evaluation files are unavailable.');
      const [league, benchmark] = await Promise.all([
        leagueResponse.json() as Promise<ArchivedTournament>,
        benchmarkResponse.json() as Promise<RandomBenchmarkResult>,
      ]);
      this.archives[scenario] = { league: restoreTournament(league), benchmark };
    } catch (error) {
      this.archiveErrors[scenario] = errorMessage(error);
    } finally {
      this.loading.delete(scenario);
      if (this.scenario === scenario) this.refreshArchive();
    }
  }

  private comparisonTable({ league, benchmark }: EvaluationArchive): string {
    const rated = new Map(league.standings.map((row) => [row.policy, row]));
    const baseline = new Map(benchmark.standings.map((row) => [row.policy, row]));
    return `<p class="compact muted ranking-scroll-hint">Scroll horizontally for additional statistics.</p><div class="table-scroll"><table class="rating-comparison-table" aria-label="Model comparison by league Elo and measured random benchmark"><thead><tr><th scope="col">Strategy</th><th scope="col">League Elo</th><th scope="col">vs Random wins</th><th scope="col">League wins</th><th scope="col">Random-reference Elo</th><th scope="col">Lift vs control</th></tr></thead><tbody>${league.elo.standings
      .map((row) => {
        const leagueRow = rated.get(row.policy)!;
        const control = baseline.get(row.policy)!;
        return `<tr><th scope="row"><i class="rating-dot" style="--rating-color:${POLICY_COLORS[row.policy]}"></i>${e(row.name)}</th><td><strong class="rating-cell">${number(row.rating, 0)}</strong><small>${signed(row.change)} Elo</small></td><td><strong>${pct(control.winRate, 1)}</strong><small>${pct(control.confidenceInterval[0], 1)}–${pct(control.confidenceInterval[1], 1)} CI</small></td><td>${pct(leagueRow.winRate, 1)}<small>${leagueRow.games} appearances</small></td><td>${number(control.eloVsRandom, 0)}</td><td>${signed(control.winRateLift * 100, 1)} pp${control.liftInterval ? `<small>${signed(control.liftInterval[0] * 100, 1)}–${signed(control.liftInterval[1] * 100, 1)} pp CI</small>` : ''}</td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  }

  private archiveContent(): string {
    const archive = this.archives[this.scenario];
    if (!archive) {
      const error = this.archiveErrors[this.scenario];
      return `<div class="empty">${error ? e(error) : 'Loading the recorded evaluation…'}${error ? '<button class="secondary small-button" id="retry-archive">Retry</button>' : ''}</div>`;
    }
    const { league, benchmark } = archive;
    const top = league.elo.standings[0];
    const random = league.elo.standings.find((row) => row.policy === 'random')!;
    const control = benchmark.standings.find((row) => row.policy === 'random')!;
    const bars = [...benchmark.standings].sort((a, b) => b.winRate - a.winRate);
    return `<div class="metric-grid ranking-metrics"><div><small>Rated league matches</small><strong>${league.matches.length.toLocaleString()}</strong></div><div><small>Random benchmark matches</small><strong>${benchmark.matches.length.toLocaleString()}</strong></div><div><small>Highest final league Elo</small><strong>${number(top.rating, 0)}</strong><small>${e(top.name)}</small></div><div><small>Random league Elo</small><strong>${number(random.rating, 0)}</strong><small>${pct(control.winRate, 1)} all-random control wins</small></div></div>${this.comparisonTable(archive)}<p class="compact muted ranking-note">The rated league starts at 1500 and updates Elo after every match (K = ${league.elo.kFactor}). The random benchmark uses ${benchmark.config.players} seats, ${benchmark.config.gamesPerSeat} distinct seeds per focal seat and a fixed 1500 reference. Its smoothed performance ratings are comparable within the benchmark. A perfect sample yields the same finite rating for every undefeated policy.</p><div class="two-grid ranking-visuals"><article class="ranking-plot"><h3>League Elo progression</h3><p class="compact muted">Rating after each of ${league.matches.length.toLocaleString()} matches</p>${ratingHistoryMarkup('archive-elo-chart', league.config.policies)}</article><article class="ranking-plot"><h3>Win rate against random opponents</h3><p class="compact muted">${benchmark.config.gamesPerSeat * benchmark.config.players} matches per focal strategy · Wilson 95% intervals</p><div class="benchmark-bars">${bars.map((row) => `<div class="benchmark-bar"><div><span>${e(row.name)}</span><strong>${pct(row.winRate, 1)}</strong></div><div class="standing-bar"><i style="width:${row.winRate * 100}%;background:${POLICY_COLORS[row.policy]}"></i><span class="interval-line" style="left:${row.confidenceInterval[0] * 100}%;width:${(row.confidenceInterval[1] - row.confidenceInterval[0]) * 100}%"></span></div></div>`).join('')}</div></article></div><div class="toolbar"><a class="button secondary" href="${pageUrl(`examples/elo_${this.scenario}.json`)}" download>Download league data</a><a class="button secondary" href="${pageUrl(`examples/random_benchmark_${this.scenario}.json`)}" download>Download random benchmark</a><a href="${pageUrl('examples/elo_benchmark_dashboard.png')}" target="_blank" rel="noopener">Full evaluation figure</a><a href="${pageUrl('docs/learning.html')}">Evaluation method</a></div>`;
  }

  private benchmarkProgress(): string {
    const progress = this.total
      ? `<div class="progress-banner"><strong>${this.completed.toLocaleString()} / ${this.total.toLocaleString()} matches</strong><div class="progress-line"><i style="width:${(this.completed / this.total) * 100}%"></i></div></div>`
      : '';
    return `${this.message ? `<div class="notice" role="status">${e(this.message)}</div>` : ''}${progress}${baselineStandings(this.rows)}${this.result ? '<button class="secondary" id="export-benchmark">Export random benchmark</button>' : ''}`;
  }

  private render(): void {
    if (!this.root) return;
    const o = this.options;
    const disabled = this.worker ? 'disabled' : '';
    this.root.innerHTML = `<section class="page-heading"><div><h1>Strategy rankings</h1><p>Compare the trained agents in rated leagues and controlled matches against uniformly random decisions.</p></div><a href="#training" class="button primary">Run a rated tournament</a></section><section class="panel"><div class="panel-heading ranking-header"><div><h2>Included strategy evaluation</h2><p>Recorded matches with balanced seat appearances and independent evaluation seeds.</p></div><label class="ranking-select">Archived scenario<select id="ranking-scenario"><option value="base" ${this.scenario === 'base' ? 'selected' : ''}>Base rules</option><option value="modules" ${this.scenario === 'modules' ? 'selected' : ''}>All five modules</option></select></label></div><div id="archive-evaluation">${this.archiveContent()}</div></section><section class="panel benchmark-panel"><div class="panel-heading"><div><h2>Run a random-opponent benchmark</h2><p>Each focal strategy plays every seat against random opponents using identical seed schedules. The all-random control is included automatically.</p></div>${this.worker ? '<button class="secondary" id="stop-benchmark">Stop benchmark</button>' : ''}</div><div class="two-grid benchmark-layout"><form id="benchmark-form"><div class="form-grid two"><label>Games per focal seat<input name="games-per-seat" type="number" min="1" max="1000" value="${o.gamesPerSeat}"></label><label>Seats per match<input name="players" type="number" min="2" max="6" value="${o.players}"></label><label>Evaluation seed<input name="seed" type="number" value="${o.seed}"></label><label>Round limit<input name="rounds" type="number" min="2" max="100" value="${o.maxRounds}"></label><label>Target prestige<input name="target" type="number" min="5" max="40" value="${o.targetScore}"></label><label>Search rollouts<input name="samples" type="number" min="4" max="500" value="${o.rollout?.samples ?? 12}"></label></div><h3>Focal strategies</h3><div class="module-choice-row"><label class="checkbox-label"><input type="checkbox" checked disabled>Random control</label>${POLICY_IDS.filter(
      (id) => id !== 'random',
    )
      .map(
        (id) =>
          `<label class="checkbox-label"><input type="checkbox" name="benchmark-policy" value="${id}" ${o.policies.includes(id) ? 'checked' : ''}>${e(POLICY_LABELS[id])}</label>`,
      )
      .join(
        '',
      )}</div><h3>Evaluation modules</h3><div class="module-choice-row">${MODULE_IDS.map((id) => `<label class="checkbox-label"><input type="checkbox" name="benchmark-module" value="${id}" ${o.modules.includes(id) ? 'checked' : ''}>${e(MODULE_INFO[id].name)}</label>`).join('')}</div><button class="primary" type="submit" ${disabled}>Run benchmark</button></form><div id="benchmark-progress">${this.benchmarkProgress()}</div></div></section>`;
    this.bind();
    requestAnimationFrame(() => this.draw());
  }

  private refreshArchive(): void {
    if (!this.root) return;
    element(this.root, '#archive-evaluation').innerHTML = this.archiveContent();
    this.root.querySelector('#retry-archive')?.addEventListener('click', () => {
      void this.loadArchive(this.scenario);
    });
    requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    const canvas = this.root?.querySelector<HTMLCanvasElement>('#archive-elo-chart');
    const archive = this.archives[this.scenario];
    if (canvas && archive) drawEloHistory(canvas, archive.league.elo.history);
  }

  private finish(message: string): void {
    this.worker?.terminate();
    this.worker = null;
    this.message = message;
    this.render();
  }

  private startBenchmark(): void {
    this.rows = [];
    this.result = null;
    this.completed = 0;
    this.total = this.options.gamesPerSeat * this.options.players * this.options.policies.length;
    this.message = '';
    const worker = createWorker();
    this.worker = worker;
    this.render();
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if (data.kind === 'benchmark-progress') {
        this.completed = data.completed;
        this.total = data.total;
        this.rows = data.standings;
        if (this.root)
          element(this.root, '#benchmark-progress').innerHTML = this.benchmarkProgress();
      } else if (data.kind === 'benchmark-result') {
        this.result = data.result;
        this.rows = data.result.standings;
        this.completed = data.result.matches.length;
        this.total = this.completed;
        this.finish('Random benchmark completed. Export the measured match results.');
      } else if (data.kind === 'error') this.finish(data.message);
    };
    worker.onerror = () => {
      if (worker === this.worker) this.finish('The benchmark worker stopped unexpectedly.');
    };
    worker.postMessage({
      kind: 'benchmark',
      options: this.options,
      models: exportModels(this.context.models),
    });
  }

  private bind(): void {
    const root = this.root!;
    element<HTMLSelectElement>(root, '#ranking-scenario').addEventListener('change', (event) => {
      this.scenario = (event.target as HTMLSelectElement).value as Scenario;
      this.refreshArchive();
      void this.loadArchive(this.scenario);
    });
    element<HTMLFormElement>(root, '#benchmark-form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.worker) return;
      const data = new FormData(event.target as HTMLFormElement);
      this.options = {
        gamesPerSeat: Number(data.get('games-per-seat')),
        players: Number(data.get('players')),
        seed: Number(data.get('seed')),
        maxRounds: Number(data.get('rounds')),
        targetScore: Number(data.get('target')),
        policies: ['random', ...(data.getAll('benchmark-policy') as PolicyId[])],
        modules: data.getAll('benchmark-module') as ModuleId[],
        rollout: { samples: Number(data.get('samples')), horizon: 10, candidateLimit: 5 },
      };
      this.startBenchmark();
    });
    root.querySelector('#stop-benchmark')?.addEventListener('click', () => {
      this.finish('Benchmark stopped. Completed-match statistics remain visible.');
    });
    root.querySelector('#export-benchmark')?.addEventListener('click', () => {
      downloadJson('archipelago-random-benchmark.json', this.result);
    });
    root.querySelector('#retry-archive')?.addEventListener('click', () => {
      void this.loadArchive(this.scenario);
    });
  }
}
