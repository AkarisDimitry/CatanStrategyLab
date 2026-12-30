/** Browser training, model import/export, and seat-balanced tournaments. */

import {
  continueElo,
  DEFAULT_ELO_K,
  DEFAULT_TRAINING,
  INITIAL_ELO,
  POLICY_IDS,
  POLICY_LABELS,
  exportModels,
  restoreTournament,
} from '../ai/index.ts';
import type {
  ArchivedTournament,
  EloSnapshot,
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
  drawEloHistory,
  leagueStandings,
  ratingHistoryMarkup,
  RATED_LEAGUE_STORAGE,
} from './evaluation-ui.ts';
import {
  downloadJson,
  element,
  errorMessage,
  escapeHtml as e,
  loadLocal,
  number,
  pageUrl,
  readJsonFile,
  saveLocal,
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
    policies: [...POLICY_IDS],
    players: 3,
    games: 24,
    seed: 2029,
    modules: [],
    targetScore: 15,
    maxRounds: 35,
    rollout: { samples: 18, horizon: 12, candidateLimit: 7 },
    elo: { kFactor: DEFAULT_ELO_K },
  };
  private active: 'train' | 'tournament' | null = null;
  private worker: Worker | null = null;
  private partialCheckpoint: ModelCheckpoints | null = null;
  private progress: TrainingProgress[] = [];
  private trainingReport: TrainingReport | null = null;
  private standings: TournamentRow[] = [];
  private eloHistory: EloSnapshot[] = [];
  private tournamentResult: TournamentResult | null = null;
  private lastCompletedLeague: TournamentResult | null = null;
  private tournamentCompleted = 0;
  private message = '';
  private included: TournamentResult | null = null;
  private refreshPending = false;

  constructor(context: AppContext) {
    this.context = context;
    const saved = loadLocal<ArchivedTournament>(RATED_LEAGUE_STORAGE);
    if (saved) {
      try {
        const result = restoreTournament(saved);
        this.lastCompletedLeague = result;
        this.tournamentResult = result;
        this.standings = result.standings;
        this.eloHistory = result.elo.history;
        this.tournamentCompleted = result.matches.length;
        this.tournamentOptions = {
          ...result.config,
          seed: Number.isSafeInteger(result.config.seed + 1) ? result.config.seed + 1 : 2029,
          elo: { kFactor: result.elo.kFactor },
        };
      } catch {
        /* An unavailable or incompatible local report does not prevent a new league. */
      }
    }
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
        this.included = restoreTournament((await response.json()) as ArchivedTournament);
        const container = this.root?.querySelector('#included-evaluation');
        if (container) container.innerHTML = this.includedEvaluation();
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

  private tournamentProgress(): string {
    return `${this.tournamentCompleted ? `<p class="compact muted">${this.tournamentCompleted}/${this.tournamentOptions.games} completed matches · Elo updates after every match</p>` : ''}${leagueStandings(this.standings)}${
      this.eloHistory.length > 1
        ? ratingHistoryMarkup(
            'live-elo-chart',
            this.standings.map((row) => row.policy),
          )
        : ''
    }${this.tournamentResult ? '<button class="secondary small-button" id="export-tournament">Export tournament results</button>' : ''}`;
  }

  private includedEvaluation(): string {
    if (!this.included) return '';
    return `<section class="panel"><div class="panel-heading"><div><h2>Original held-out evaluation</h2><p>${this.included.config.games} archived matches, ${this.included.config.players} seats and seed ${this.included.config.seed}. Elo is reconstructed from the recorded outcomes.</p></div><a class="secondary button" href="${pageUrl('examples/tournament_base.json')}" target="_blank">Result data</a></div>${leagueStandings(this.included.standings)}<img class="gallery-image" src="${pageUrl('examples/strategy_dashboard.png')}" alt="Measured training and tournament diagnostics" loading="lazy"></section>`;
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
    this.root.innerHTML = `<section class="page-heading"><div><h1>Learning and tournaments</h1><p>Train action values from actual match returns. Evaluate strategies with independent seeds, balanced seats and Elo.</p></div><div class="toolbar"><a class="button secondary" href="#rankings">Compare rankings</a><button id="models-export" class="secondary">Export models</button><label class="button secondary file-label">Import models<input id="models-import" type="file" accept="application/json,.json" ${disabled}></label><button id="restore-models" class="secondary" ${disabled}>Restore included models</button></div></section>${this.models()}${this.message ? `<div class="notice" role="status">${e(this.message)}</div>` : ''}
    <div class="two-grid training-layout"><section class="panel"><div class="panel-heading"><div><h2>Learn by simulation</h2><p>Every-visit Monte Carlo control and neural fitting from real terminal outcomes.</p></div>${this.active === 'train' ? '<button class="secondary" id="stop-training">Stop training</button>' : ''}</div><form id="train-form"><div class="form-grid two"><label>Training mode<select name="mode"><option value="self-play" ${t.mode === 'self-play' ? 'selected' : ''}>Self-play</option><option value="tournament" ${t.mode === 'tournament' ? 'selected' : ''}>Tournament league</option></select></label><label>Train model<select name="learner"><option value="both" ${t.learner === 'both' ? 'selected' : ''}>Both models</option><option value="mc" ${t.learner === 'mc' ? 'selected' : ''}>Monte Carlo table</option><option value="neural" ${t.learner === 'neural' ? 'selected' : ''}>Neural network</option></select></label><label>Episodes<input name="episodes" type="number" min="1" max="10000" value="${t.episodes}"></label><label>Players<input name="players" type="number" min="2" max="6" value="${t.players}"></label><label>Seed<input name="seed" type="number" value="${t.seed}"></label><label>Round limit<input name="rounds" type="number" min="2" max="100" value="${t.maxRounds}"></label><label>Exploration ε<input name="epsilon" type="number" min="0" max="1" step="0.01" value="${t.epsilon}"></label><label>Learning rate<input name="lr" type="number" min="0.0001" max="0.1" step="0.0001" value="${t.learningRate}"></label><label>Final fitting epochs<input name="epochs" type="number" min="1" max="30" value="${t.neuralEpochs}"></label><label>Target prestige<input name="target" type="number" min="5" max="40" value="${t.targetScore}"></label></div><h3>Training modules</h3>${this.moduleChoices(t.modules, 'train')}<label class="checkbox-label"><input name="vary" type="checkbox" ${t.varyModules ? 'checked' : ''}> Vary additional modules across episodes</label><h3>League opponents</h3>${this.policyChoices(t.opponents, 'train')}<button class="primary" type="submit" ${disabled}>Start learning</button></form><div id="training-progress">${this.trainProgress()}</div></section>
    <section class="panel"><div class="panel-heading"><div><h2>Rated strategy tournament</h2><p>Balanced seats and pairwise Elo updates from final match placements.</p></div>${this.active === 'tournament' ? '<button class="secondary" id="stop-tournament">Stop tournament</button>' : ''}</div><form id="tournament-form"><div class="form-grid two"><label>Matches<input name="games" type="number" min="1" max="10000" value="${o.games}"></label><label>Seats per match<input name="players" type="number" min="2" max="6" value="${o.players}"></label><label>Evaluation seed<input name="seed" type="number" value="${o.seed}"></label><label>Round limit<input name="rounds" type="number" min="2" max="100" value="${o.maxRounds}"></label><label>Target prestige<input name="target" type="number" min="5" max="40" value="${o.targetScore}"></label><label>Search rollouts<input name="samples" type="number" min="4" max="500" value="${o.rollout?.samples ?? 18}"></label><label>Elo K-factor<input name="elo-k" type="number" min="1" max="128" value="${o.elo?.kFactor ?? DEFAULT_ELO_K}"></label></div><h3>Competing models</h3>${this.policyChoices(o.policies, 'tournament')}<h3>Evaluation modules</h3>${this.moduleChoices(o.modules, 'tournament')}${this.lastCompletedLeague ? `<label class="checkbox-label"><input type="checkbox" name="continue-elo"> Continue last league ratings (same scenario, new seed)</label>` : '<p class="compact muted">New leagues start at 1500 Elo per strategy.</p>'}<button type="submit" class="primary" ${disabled}>Run tournament</button></form><div id="tournament-progress">${this.tournamentProgress()}</div></section></div>
    <div id="included-evaluation">${this.includedEvaluation()}</div>`;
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
    const eloCanvas = this.root?.querySelector<HTMLCanvasElement>('#live-elo-chart');
    if (eloCanvas) drawEloHistory(eloCanvas, this.eloHistory);
  }
  private refreshProgress(): void {
    if (!this.root || this.refreshPending) return;
    this.refreshPending = true;
    requestAnimationFrame(() => {
      this.refreshPending = false;
      if (!this.root || !this.active) return;
      if (this.active === 'train')
        element(this.root, '#training-progress').innerHTML = this.trainProgress();
      else element(this.root, '#tournament-progress').innerHTML = this.tournamentProgress();
      this.draw();
    });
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
    this.eloHistory = [
      {
        match: 0,
        ratings: Object.fromEntries(
          this.tournamentOptions.policies.map((policy) => [
            policy,
            this.tournamentOptions.elo?.initialRatings?.[policy] ?? INITIAL_ELO,
          ]),
        ),
      },
    ];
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
        this.eloHistory.push(data.ratings);
        this.refreshProgress();
      } else if (data.kind === 'tournament-result') {
        this.tournamentResult = data.result;
        this.lastCompletedLeague = data.result;
        this.standings = data.result.standings;
        this.eloHistory = data.result.elo.history;
        this.tournamentCompleted = data.result.matches.length;
        this.stop(false);
        const saved = saveLocal(RATED_LEAGUE_STORAGE, data.result);
        this.message = saved
          ? 'Rated tournament completed. Elo history saved locally; export the full results anytime.'
          : 'Rated tournament completed. Export the full results to retain the Elo history.';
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
      const options: TournamentOptions = {
        ...this.tournamentOptions,
        games: Number(data.get('games')),
        players: Number(data.get('players')),
        seed: Number(data.get('seed')),
        maxRounds: Number(data.get('rounds')),
        targetScore: Number(data.get('target')),
        modules: data.getAll('tournament-module') as ModuleId[],
        policies: data.getAll('tournament-policy') as PolicyId[],
        rollout: {
          samples: Number(data.get('samples')),
          horizon: this.tournamentOptions.rollout?.horizon ?? 12,
          candidateLimit: this.tournamentOptions.rollout?.candidateLimit ?? 7,
        },
        elo: { kFactor: Number(data.get('elo-k')) },
      };
      try {
        if (data.has('continue-elo') && this.lastCompletedLeague)
          options.elo = continueElo(this.lastCompletedLeague, options);
      } catch (error) {
        this.message = errorMessage(error);
        this.render();
        return;
      }
      this.tournamentOptions = options;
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
