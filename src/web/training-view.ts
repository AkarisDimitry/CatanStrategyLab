/** Browser training, model import/export, and seat-balanced tournaments. */

import { DEFAULT_TRAINING, POLICY_IDS, POLICY_LABELS, exportModels } from '../ai/index.ts';
import type {
  ModelCheckpoints,
  PolicyId,
  TournamentOptions,
  TournamentResult,
  TournamentRow,
  TrainingOptions,
  TrainingProgress,
} from '../ai/index.ts';
import { MODULE_IDS, MODULE_INFO } from '../engine/index.ts';
import type { ModuleId } from '../engine/index.ts';
import type { AppContext, View } from './context.ts';
import { createWorker } from './context.ts';
import { drawProgressChart } from './charts.ts';
import {
  downloadJson,
  element,
  errorMessage,
  escapeHtml as e,
  number,
  pageUrl,
  pct,
  readJsonFile,
} from './dom.ts';

interface TrainingReport {
  config: TrainingOptions;
  history: TrainingProgress[];
  finalLoss: number | null;
  totalExperiences: number;
  elapsedMs: number;
}

export class TrainingView implements View {
  private root: HTMLElement | null = null;
  private context: AppContext;
  private trainOptions: TrainingOptions = {
    ...DEFAULT_TRAINING,
    modules: [],
    opponents: [...DEFAULT_TRAINING.opponents],
    episodes: 40,
  };
  private tournamentOptions: TournamentOptions = {
    policies: ['random', 'balanced', 'builder', 'merchant', 'mc', 'neural', 'hybrid'],
    players: 3,
    games: 24,
    seed: 2029,
    modules: [],
    targetScore: 15,
    maxRounds: 35,
    rollout: { samples: 18, horizon: 12, candidateLimit: 7 },
  };
  private active: 'train' | 'tournament' | null = null;
  private worker: Worker | null = null;
  private partialCheckpoint: ModelCheckpoints | null = null;
  private progress: TrainingProgress[] = [];
  private trainingReport: TrainingReport | null = null;
  private standings: TournamentRow[] = [];
  private tournamentResult: TournamentResult | null = null;
  private tournamentCompleted = 0;
  private message = '';
  private included: TournamentResult | null = null;

  constructor(context: AppContext) {
    this.context = context;
  }
  show(root: HTMLElement): void {
    this.root = root;
    this.render();
    if (!this.included) void this.loadIncluded();
  }
  hide(): void {
    this.root = null;
  }
  resize(): void {
    this.draw();
  }
  private async loadIncluded(): Promise<void> {
    try {
      const response = await fetch(pageUrl('examples/tournament_base.json'));
      if (response.ok) {
        this.included = (await response.json()) as TournamentResult;
        if (this.root && !this.active) this.render();
      }
    } catch {
      /* The live tournament remains usable without example assets. */
    }
  }
  private stop(applyPartial = true): void {
    this.worker?.terminate();
    this.worker = null;
    if (applyPartial && this.partialCheckpoint)
      this.context.updateModels(this.partialCheckpoint, 'Partial training checkpoint');
    this.active = null;
    this.partialCheckpoint = null;
  }

  private moduleChoices(modules: ModuleId[], prefix: string): string {
    return `<div class="module-choice-row">${MODULE_IDS.map((module) => `<label class="checkbox-label"><input type="checkbox" name="${prefix}-module" value="${module}" ${modules.includes(module) ? 'checked' : ''}>${MODULE_INFO[module].name}</label>`).join('')}</div>`;
  }
  private policyChoices(policies: PolicyId[], prefix: string): string {
    return `<div class="module-choice-row">${POLICY_IDS.map((id) => `<label class="checkbox-label"><input type="checkbox" name="${prefix}-policy" value="${id}" ${policies.includes(id) ? 'checked' : ''}>${POLICY_LABELS[id]}</label>`).join('')}</div>`;
  }

  private standingsTable(rows: TournamentRow[]): string {
    if (!rows.length)
      return '<div class="empty">Run a tournament to compare strategy results.</div>';
    const colors = [
      '#a4e3cb',
      '#b8baf2',
      '#f4b6d3',
      '#a3d1ee',
      '#f1ce9a',
      '#c9e4a8',
      '#f7b4a2',
      '#abbcee',
    ];
    return `<div class="standings">${rows.map((row, index) => `<article class="standing"><div><strong>${index + 1}. ${e(row.name)}</strong><strong>${pct(row.winRate, 1)}</strong></div><div class="standing-bar"><i style="width:${row.winRate * 100}%;background:${colors[index % colors.length]}"></i></div><small>${row.games} games · ${number(row.wins, 1)} wins · mean prestige ${number(row.meanScore, 1)} · interval ${pct(row.confidenceInterval[0], 1)}–${pct(row.confidenceInterval[1], 1)}</small><small>Seat appearances: ${row.seatCounts.join(' / ')}</small></article>`).join('')}</div>`;
  }

  private trainProgress(): string {
    const latest = this.progress.at(-1);
    if (!latest)
      return '<div class="empty">Start self-play or league training to collect observed returns.</div>';
    return `<div class="progress-banner"><strong>${latest.episode}/${latest.total} episodes</strong><div class="progress-line"><i style="width:${(latest.episode / latest.total) * 100}%"></i></div></div><div class="metric-grid"><div><small>Learned states</small><strong>${latest.tableSize.toLocaleString()}</strong></div><div><small>Replay samples</small><strong>${latest.replaySize.toLocaleString()}</strong></div><div><small>Mean prestige</small><strong>${number(latest.meanLearnerScore, 1)}</strong></div><div><small>${latest.learnerWin === null ? 'Mean return' : 'Last match'}</small><strong>${latest.learnerWin === null ? number(latest.meanReturn, 2) : latest.learnerWin > 0 ? 'Win' : 'Loss'}</strong></div><div><small>Neural MSE</small><strong>${latest.loss === null ? '—' : number(latest.loss, 4)}</strong></div></div><canvas id="learning-chart" class="learning-chart" aria-label="Actual learning progress"></canvas>${this.trainingReport ? `<div class="notice success">Completed ${this.trainingReport.totalExperiences.toLocaleString()} observed decisions in ${number(this.trainingReport.elapsedMs / 1000, 2)} seconds.</div><button id="export-training" class="secondary small-button">Export training measurements</button>` : ''}`;
  }

  private models(): string {
    const mc = this.context.models.mc,
      nn = this.context.models.neural;
    return `<div class="two-grid"><article class="panel model-card"><div class="section-line"><h2>Monte Carlo return table</h2><span class="method-mark">MC</span></div><strong class="big-value">${mc.size.toLocaleString()}</strong><p>Distinct state-action estimates · ${mc.metadata.episodes} trained episodes</p><small>${mc.metadata.modules.join(', ') || 'Base / untrained configuration'}</small></article><article class="panel model-card"><div class="section-line"><h2>Neural value model</h2><span class="method-mark neural">NN</span></div><strong class="big-value">${nn.architecture.join(' → ')}</strong><p>Graph-aware action features · ${nn.metadata.episodes} trained episodes</p><small>${nn.metadata.modules.join(', ') || 'Base / untrained configuration'}</small></article></div>`;
  }

  private render(): void {
    if (!this.root) return;
    const t = this.trainOptions,
      o = this.tournamentOptions,
      disabled = this.active ? 'disabled' : '';
    this.root.innerHTML = `<section class="page-heading"><div><h1>Learning and tournaments</h1><p>Train action values from actual match returns. Evaluate strategies with independent seeds and balanced seats.</p></div><div class="toolbar"><button id="models-export" class="secondary">Export models</button><label class="button secondary file-label">Import models<input id="models-import" type="file" accept="application/json,.json" ${disabled}></label><button id="restore-models" class="secondary" ${disabled}>Restore included models</button></div></section>${this.models()}${this.message ? `<div class="notice" role="status">${e(this.message)}</div>` : ''}
    <div class="two-grid training-layout"><section class="panel"><div class="panel-heading"><div><h2>Learn by simulation</h2><p>Every-visit Monte Carlo control and neural fitting from real terminal outcomes.</p></div>${this.active === 'train' ? '<button class="secondary" id="stop-training">Stop training</button>' : ''}</div><form id="train-form"><div class="form-grid two"><label>Training mode<select name="mode"><option value="self-play" ${t.mode === 'self-play' ? 'selected' : ''}>Self-play</option><option value="tournament" ${t.mode === 'tournament' ? 'selected' : ''}>Tournament league</option></select></label><label>Train model<select name="learner"><option value="both" ${t.learner === 'both' ? 'selected' : ''}>Both models</option><option value="mc" ${t.learner === 'mc' ? 'selected' : ''}>Monte Carlo table</option><option value="neural" ${t.learner === 'neural' ? 'selected' : ''}>Neural network</option></select></label><label>Episodes<input name="episodes" type="number" min="1" max="10000" value="${t.episodes}"></label><label>Players<input name="players" type="number" min="2" max="6" value="${t.players}"></label><label>Seed<input name="seed" type="number" value="${t.seed}"></label><label>Round limit<input name="rounds" type="number" min="2" max="100" value="${t.maxRounds}"></label><label>Exploration ε<input name="epsilon" type="number" min="0" max="1" step="0.01" value="${t.epsilon}"></label><label>Learning rate<input name="lr" type="number" min="0.0001" max="0.1" step="0.0001" value="${t.learningRate}"></label><label>Final fitting epochs<input name="epochs" type="number" min="1" max="30" value="${t.neuralEpochs}"></label><label>Target prestige<input name="target" type="number" min="5" max="40" value="${t.targetScore}"></label></div><h3>Training modules</h3>${this.moduleChoices(t.modules, 'train')}<label class="checkbox-label"><input name="vary" type="checkbox" ${t.varyModules ? 'checked' : ''}> Vary additional modules across episodes</label><h3>League opponents</h3>${this.policyChoices(t.opponents, 'train')}<button class="primary" type="submit" ${disabled}>Start learning</button></form><div id="training-progress">${this.trainProgress()}</div></section>
    <section class="panel"><div class="panel-heading"><div><h2>Strategy tournament</h2><p>Choose competing policies and scenario rules. Seats rotate across matches.</p></div>${this.active === 'tournament' ? '<button class="secondary" id="stop-tournament">Stop tournament</button>' : ''}</div><form id="tournament-form"><div class="form-grid two"><label>Matches<input name="games" type="number" min="1" max="10000" value="${o.games}"></label><label>Seats per match<input name="players" type="number" min="2" max="6" value="${o.players}"></label><label>Evaluation seed<input name="seed" type="number" value="${o.seed}"></label><label>Round limit<input name="rounds" type="number" min="2" max="100" value="${o.maxRounds}"></label><label>Target prestige<input name="target" type="number" min="5" max="40" value="${o.targetScore}"></label><label>Search rollouts<input name="samples" type="number" min="4" max="500" value="${o.rollout?.samples ?? 18}"></label></div><h3>Competing models</h3>${this.policyChoices(o.policies, 'tournament')}<h3>Evaluation modules</h3>${this.moduleChoices(o.modules, 'tournament')}<button type="submit" class="primary" ${disabled}>Run tournament</button></form><div id="tournament-progress">${this.tournamentCompleted ? `<p class="compact muted">${this.tournamentCompleted} finished matches</p>` : ''}${this.standingsTable(this.standings)}${this.tournamentResult ? '<button class="secondary small-button" id="export-tournament">Export tournament results</button>' : ''}</div></section></div>
    ${this.included ? `<section class="panel"><div class="panel-heading"><div><h2>Included held-out evaluation</h2><p>Measured ${this.included.config.games} matches with seed ${this.included.config.seed}, ${this.included.config.players} seats, and the archived trained models.</p></div><a class="secondary button" href="${pageUrl('examples/tournament_base.json')}" target="_blank">Result data</a></div>${this.standingsTable(this.included.standings)}<img class="gallery-image" src="${pageUrl('examples/strategy_dashboard.png')}" alt="Measured training and tournament diagnostics" loading="lazy"></section>` : ''}`;
    this.bind();
    requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    const canvas = this.root?.querySelector<HTMLCanvasElement>('#learning-chart');
    if (canvas)
      drawProgressChart(canvas, [
        {
          name: 'Mean return',
          color: '#a6e3c8',
          values: this.progress.map((row) => row.meanReturn),
        },
        { name: 'Neural MSE', color: '#efacd0', values: this.progress.map((row) => row.loss) },
        {
          name: 'League win',
          color: '#edcf91',
          values: this.progress.map((row) => row.learnerWin),
        },
      ]);
  }
  private refreshProgress(): void {
    if (!this.root) return;
    const train = this.root.querySelector('#training-progress');
    if (train) train.innerHTML = this.trainProgress();
    const tournament = this.root.querySelector('#tournament-progress');
    if (tournament)
      tournament.innerHTML = `<p class="muted compact">${this.tournamentCompleted}/${this.tournamentOptions.games} matches complete</p>${this.standingsTable(this.standings)}`;
    requestAnimationFrame(() => this.draw());
  }

  private startTraining(): void {
    this.active = 'train';
    this.progress = [];
    this.trainingReport = null;
    this.message = '';
    this.partialCheckpoint = null;
    this.render();
    const worker = createWorker();
    this.worker = worker;
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if (data.kind === 'train-progress') {
        this.progress.push(data.progress);
        if (data.checkpoint) this.partialCheckpoint = data.checkpoint;
        this.refreshProgress();
      } else if (data.kind === 'train-result') {
        this.trainingReport = data.result;
        this.context.updateModels(data.models, 'Browser-trained checkpoint');
        this.stop(false);
        this.message =
          'Training completed. The resulting models are available in Play and future tournaments.';
        this.render();
      } else if (data.kind === 'error') {
        this.message = data.message;
        this.stop();
        this.render();
      }
    };
    worker.onerror = () => {
      this.message = 'Training worker stopped unexpectedly.';
      this.stop();
      this.render();
    };
    worker.postMessage({
      kind: 'train',
      options: this.trainOptions,
      models: exportModels(this.context.models),
    });
  }
  private startTournament(): void {
    this.active = 'tournament';
    this.standings = [];
    this.tournamentResult = null;
    this.tournamentCompleted = 0;
    this.message = '';
    this.render();
    const worker = createWorker();
    this.worker = worker;
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if (data.kind === 'tournament-progress') {
        this.tournamentCompleted = data.completed;
        this.standings = data.standings;
        this.refreshProgress();
      } else if (data.kind === 'tournament-result') {
        this.tournamentResult = data.result;
        this.standings = data.result.standings;
        this.tournamentCompleted = data.result.matches.length;
        this.stop(false);
        this.message = 'Tournament completed. Download the full per-match results.';
        this.render();
      } else if (data.kind === 'error') {
        this.message = data.message;
        this.stop(false);
        this.render();
      }
    };
    worker.onerror = () => {
      this.message = 'Tournament worker stopped unexpectedly.';
      this.stop(false);
      this.render();
    };
    worker.postMessage({
      kind: 'tournament',
      options: this.tournamentOptions,
      models: exportModels(this.context.models),
    });
  }

  private bind(): void {
    const root = this.root!;
    element<HTMLFormElement>(root, '#train-form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.active) return;
      const data = new FormData(event.target as HTMLFormElement);
      this.trainOptions = {
        ...this.trainOptions,
        mode: String(data.get('mode')) as TrainingOptions['mode'],
        learner: String(data.get('learner')) as TrainingOptions['learner'],
        episodes: Number(data.get('episodes')),
        players: Number(data.get('players')),
        seed: Number(data.get('seed')),
        maxRounds: Number(data.get('rounds')),
        targetScore: Number(data.get('target')),
        epsilon: Number(data.get('epsilon')),
        learningRate: Number(data.get('lr')),
        neuralEpochs: Number(data.get('epochs')),
        modules: data.getAll('train-module') as ModuleId[],
        varyModules: data.has('vary'),
        opponents: data.getAll('train-policy') as PolicyId[],
      };
      this.startTraining();
    });
    element<HTMLFormElement>(root, '#tournament-form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.active) return;
      const data = new FormData(event.target as HTMLFormElement);
      this.tournamentOptions = {
        ...this.tournamentOptions,
        games: Number(data.get('games')),
        players: Number(data.get('players')),
        seed: Number(data.get('seed')),
        maxRounds: Number(data.get('rounds')),
        targetScore: Number(data.get('target')),
        modules: data.getAll('tournament-module') as ModuleId[],
        policies: data.getAll('tournament-policy') as PolicyId[],
        rollout: { samples: Number(data.get('samples')), horizon: 12, candidateLimit: 7 },
      };
      this.startTournament();
    });
    root.querySelector('#stop-training')?.addEventListener('click', () => {
      this.stop();
      this.message =
        'Training stopped. The latest completed checkpoint was retained when available.';
      this.render();
    });
    root.querySelector('#stop-tournament')?.addEventListener('click', () => {
      this.stop(false);
      this.message = 'Tournament stopped. Completed-match statistics remain visible.';
      this.render();
    });
    root
      .querySelector('#export-training')
      ?.addEventListener('click', () =>
        downloadJson('archipelago-training.json', this.trainingReport),
      );
    root
      .querySelector('#export-tournament')
      ?.addEventListener('click', () =>
        downloadJson('archipelago-tournament.json', this.tournamentResult),
      );
    element(root, '#models-export').addEventListener('click', () =>
      downloadJson('archipelago-models.json', exportModels(this.context.models)),
    );
    element<HTMLInputElement>(root, '#models-import').addEventListener('change', async (event) => {
      try {
        this.context.updateModels(
          (await readJsonFile(event.target as HTMLInputElement)) as ModelCheckpoints,
          'Imported checkpoint',
        );
        this.message = 'Models imported.';
        this.render();
      } catch (error) {
        this.message = errorMessage(error);
        this.render();
      }
    });
    element(root, '#restore-models').addEventListener('click', async () => {
      try {
        await this.context.restoreModels();
        this.message = 'Included models restored.';
        this.render();
      } catch (error) {
        this.message = errorMessage(error);
        this.render();
      }
    });
  }
}
