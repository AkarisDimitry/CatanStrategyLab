/** Interactive original game, player controls and decision coaching. */

import {
  CHARTERS,
  MODULE_IDS,
  MODULE_INFO,
  ORDERS,
  RESOURCE_IDS,
  RESOURCE_NAMES,
  WEATHER_NAMES,
  actionCost,
  actionKey,
  actorId,
  applyAction,
  createGame,
  describeAction,
  deserializeGame,
  expectedIncome,
  formatResources,
  legalActions,
  prestigeGain,
  score,
} from '../engine/index.ts';
import type { Action, GameConfig, GameState, ModuleId } from '../engine/index.ts';
import {
  DEFAULT_ENSEMBLE_POLICIES,
  ENSEMBLE_POLICIES,
  POLICY_IDS,
  POLICY_LABELS,
  exportModels,
  makePolicy,
} from '../ai/index.ts';
import type {
  EnsemblePolicyId,
  GameEnsembleResult,
  ModelBundle,
  PolicyId,
  RankedAction,
} from '../ai/index.ts';
import { Rng } from '../engine/random.ts';
import type { AppContext, View } from './context.ts';
import { createWorker } from './context.ts';
import { drawGameBoard, PLAYER_COLORS, RESOURCE_COLORS, selectedTileDescription } from './board.ts';
import { consensusIndicators, consensusRow, leaderNames, modelBreakdown } from './ensemble-ui.ts';
import {
  downloadJson,
  element,
  errorMessage,
  escapeHtml as e,
  listen,
  loadLocal,
  number,
  readJsonFile,
  saveLocal,
} from './dom.ts';

type Controller = 'human' | PolicyId;
type CoachPolicy = PolicyId | 'ensemble';
type Saved = { state: GameState; controllers: Controller[] };
const SAVE_KEY = 'archipelago.game.v1';
const NAMES = ['You', 'Mira', 'Soren', 'Nara', 'Ivo', 'Sol'];

function controllerOptions(selected: Controller, includeHuman = true): string {
  return `${includeHuman ? `<option value="human" ${selected === 'human' ? 'selected' : ''}>Human</option>` : ''}${POLICY_IDS.map((id) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${POLICY_LABELS[id]}</option>`).join('')}`;
}

function coachOptions(selected: CoachPolicy): string {
  return `<option value="ensemble" ${selected === 'ensemble' ? 'selected' : ''}>Ensemble consensus</option>${POLICY_IDS.map((id) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${POLICY_LABELS[id]}</option>`).join('')}`;
}

function chips(resources: readonly number[], small = false): string {
  return `<div class="resource-chips ${small ? 'small' : ''}">${RESOURCE_IDS.map((id) => `<span class="resource-chip" style="--resource:${RESOURCE_COLORS[id]}" title="${RESOURCE_NAMES[id]}"><i></i>${small ? '' : `<span>${RESOURCE_NAMES[id]}</span>`}<strong>${resources[id]}</strong></span>`).join('')}</div>`;
}

function category(action: Action): string {
  if (['link', 'ferry', 'establish', 'upgrade', 'dock', 'survey'].includes(action.type))
    return 'network';
  if (['market', 'offer', 'respond'].includes(action.type)) return 'trade';
  if (['ship', 'charter'].includes(action.type)) return 'prestige';
  if (action.type === 'research') return 'research';
  return 'turn';
}
function concernsTile(action: Action, tile: number): boolean {
  return 'tile' in action
    ? action.tile === tile
    : 'from' in action && 'to' in action && (action.from === tile || action.to === tile);
}

export class PlayView implements View {
  private context: AppContext;
  private root: HTMLElement | null = null;
  private state: GameState;
  private controllers: Controller[];
  private selected: number | null = null;
  private filter = 'all';
  private selectedOnly = false;
  private setupOpen = false;
  private autoplay = false;
  private timer: number | null = null;
  private coachWorker: Worker | null = null;
  private coachPolicy: CoachPolicy = 'search';
  private recommendations: RankedAction[] = [];
  private ensembleResult: GameEnsembleResult | null = null;
  private ensembleMembers: EnsemblePolicyId[] = [...DEFAULT_ENSEMBLE_POLICIES];
  private ensembleLimit: number | 'all' = 24;
  private ensembleRollouts = 72;
  private analysisModels: ModelBundle | null = null;
  private coachBusy = false;
  private message = '';

  constructor(context: AppContext) {
    this.context = context;
    const stored = loadLocal<Saved>(SAVE_KEY);
    try {
      if (!stored) throw new Error('new');
      this.state = deserializeGame(JSON.stringify(stored.state));
      if (
        stored.controllers.length !== this.state.players.length ||
        stored.controllers.some((value) => value !== 'human' && !POLICY_IDS.includes(value))
      )
        throw new Error('controller');
      this.controllers = stored.controllers;
    } catch {
      this.state = createGame();
      this.controllers = ['human', 'balanced', 'builder'];
    }
  }

  show(root: HTMLElement): void {
    this.root = root;
    if (this.analysisModels && this.analysisModels !== this.context.models) this.clearCoach();
    this.render();
  }
  hide(): void {
    this.stopAuto();
    this.stopCoach();
    this.root = null;
  }
  resize(): void {
    this.draw();
  }

  startTutorial(modules: ModuleId[]): void {
    this.start(
      { players: ['You', 'Mira', 'Soren'], modules, seed: 42, targetScore: 15, maxRounds: 45 },
      ['human', 'balanced', 'merchant'],
    );
    this.message = `Practice expedition: ${modules.length ? modules.map((module) => MODULE_INFO[module].name).join(', ') : 'base rules'}.`;
    this.render();
  }

  private start(config: GameConfig, controllers: Controller[]): void {
    this.stopAuto();
    this.clearCoach();
    this.state = createGame(config);
    this.controllers = controllers;
    this.selected = null;
    this.filter = 'all';
    this.selectedOnly = false;
    this.setupOpen = false;
    this.message = '';
    this.persist();
    this.render();
  }

  private persist(): void {
    saveLocal(SAVE_KEY, { state: this.state, controllers: this.controllers });
  }
  private stopCoach(): void {
    this.coachWorker?.terminate();
    this.coachWorker = null;
    this.coachBusy = false;
  }
  private clearCoach(): void {
    this.stopCoach();
    this.recommendations = [];
    this.ensembleResult = null;
    this.analysisModels = null;
  }
  private stopAuto(): void {
    this.autoplay = false;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
  private queueAI(): void {
    if (
      !this.autoplay ||
      this.timer !== null ||
      this.state.status === 'finished' ||
      this.controllers[actorId(this.state)] === 'human' ||
      !this.root
    )
      return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.stepAI();
    }, 280);
  }

  private execute(action: Action): void {
    try {
      this.clearCoach();
      this.state = applyAction(this.state, action);
      this.message = '';
      this.persist();
      this.render();
      this.queueAI();
    } catch (error) {
      this.message = errorMessage(error);
      this.render();
    }
  }

  private stepAI(): void {
    if (this.state.status === 'finished') return;
    const controller = this.controllers[actorId(this.state)];
    if (controller === 'human') return;
    const actions = legalActions(this.state);
    if (!actions.length) return;
    const policy = makePolicy(controller, this.context.models, {
      samples: 24,
      horizon: 12,
      candidateLimit: 8,
    });
    const rng = new Rng(this.state.rng ^ ((this.state.steps + 1) * 2654435761));
    this.execute(policy.choose(this.state, actions, rng));
  }

  private recommend(): void {
    if (this.coachBusy || this.state.status === 'finished') return;
    if (this.coachPolicy === 'ensemble' && this.ensembleMembers.length < 2) {
      this.message = 'Select at least two decision models.';
      this.render();
      return;
    }
    this.clearCoach();
    this.coachBusy = true;
    this.message = '';
    this.analysisModels = this.context.models;
    this.render();
    this.coachWorker = createWorker();
    const worker = this.coachWorker;
    worker.onmessage = ({ data }) => {
      if (worker !== this.coachWorker) return;
      if (this.analysisModels !== this.context.models) {
        this.clearCoach();
        this.recommend();
        return;
      }
      if (data.kind === 'rank-result') this.recommendations = data.ranked;
      if (data.kind === 'ensemble-rank-result') this.ensembleResult = data.result;
      if (data.kind === 'error') this.message = data.message;
      this.stopCoach();
      this.render();
    };
    worker.onerror = () => {
      if (worker !== this.coachWorker) return;
      this.message = 'Could not finish the coach calculation.';
      this.stopCoach();
      this.render();
    };
    const models = exportModels(this.context.models);
    const seed = this.state.rng ^ 0x53a;
    if (this.coachPolicy === 'ensemble')
      worker.postMessage({
        kind: 'ensemble-rank',
        state: this.state,
        models,
        options: {
          members: this.ensembleMembers.map((policy) => ({ policy })),
          candidateLimit:
            this.ensembleLimit === 'all' ? legalActions(this.state).length : this.ensembleLimit,
          rollout: { samples: this.ensembleRollouts, horizon: 20, candidateLimit: 10 },
          seed,
        },
      });
    else
      worker.postMessage({
        kind: 'rank',
        state: this.state,
        policy: this.coachPolicy,
        models,
        options: { samples: 72, horizon: 20, candidateLimit: 10 },
        seed,
      });
  }

  private setup(): string {
    const config = this.state.config;
    return `<details class="panel setup" ${this.setupOpen ? 'open' : ''}><summary>Configure a new expedition</summary>
      <form id="game-setup"><div class="form-grid four">
      <label>Players<select name="count" id="player-count">${[2, 3, 4, 5, 6].map((n) => `<option ${n === config.players.length ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Map seed<input name="seed" type="number" value="${config.seed}" required></label>
      <label>Target prestige<input name="target" type="number" min="5" max="40" value="${config.targetScore}"></label>
      <label>Round limit<input name="rounds" type="number" min="2" max="100" value="${config.maxRounds}"></label></div>
      <div class="setup-players">${NAMES.map((name, index) => `<div class="setup-seat" data-setup-seat="${index}" ${index >= config.players.length ? 'hidden' : ''}><label><span class="seat-dot" style="--player:${PLAYER_COLORS[index]}"></span> Seat ${index + 1}<input name="name${index}" maxlength="32" value="${e(config.players[index] ?? name)}"></label><label>Controller<select name="policy${index}">${controllerOptions(this.controllers[index] ?? (index === 0 ? 'human' : 'balanced'))}</select></label></div>`).join('')}</div>
      <div class="module-grid">${MODULE_IDS.map((module) => `<label class="module-option"><input type="checkbox" name="module" value="${module}" ${config.modules.includes(module) ? 'checked' : ''}><span><strong>${MODULE_INFO[module].name}</strong><small>${MODULE_INFO[module].summary}</small></span></label>`).join('')}</div>
      <button class="primary" type="submit">Start expedition</button></form></details>`;
  }

  private actionList(actions: Action[]): string {
    const accessible = actions.filter(
      (action) =>
        (this.filter === 'all' || category(action) === this.filter) &&
        (!this.selectedOnly || this.selected === null || concernsTile(action, this.selected)),
    );
    const human = this.controllers[actorId(this.state)] === 'human';
    if (this.state.status === 'finished')
      return '<div class="empty">This expedition is complete. Configure a new game or export the final state.</div>';
    if (!accessible.length)
      return '<div class="empty">No moves match this filter. Choose another category.</div>';
    return accessible
      .map((action) => {
        const index = actions.indexOf(action),
          cost = actionCost(this.state, action),
          points = prestigeGain(action);
        const details =
          action.type === 'respond' && this.state.pendingTrade
            ? `${this.state.players[this.state.pendingTrade.from].name} offers ${this.state.pendingTrade.giveCount} ${RESOURCE_NAMES[this.state.pendingTrade.give]} for ${RESOURCE_NAMES[this.state.pendingTrade.want]}`
            : formatResources(cost);
        return `<button class="action-card ${category(action)}" data-action="${index}" ${human ? '' : 'disabled'}><span><strong>${e(describeAction(this.state, action))}</strong><small>${e(details)}</small></span>${points ? `<span class="prestige">+${points}</span>` : '<span class="action-arrow">›</span>'}</button>`;
      })
      .join('');
  }

  private ensembleSettings(): string {
    if (this.coachPolicy !== 'ensemble') return '';
    return `<details class="ensemble-settings" ${this.ensembleResult ? '' : 'open'}><summary>Ensemble models and search budget</summary><div class="module-choice-row">${ENSEMBLE_POLICIES.map((policy) => `<label class="checkbox-label"><input type="checkbox" data-ensemble-policy="${policy}" ${this.ensembleMembers.includes(policy) ? 'checked' : ''}>${e(POLICY_LABELS[policy])}</label>`).join('')}</div><div class="form-grid two compact"><label>Shared candidate limit<select id="ensemble-candidates">${[12, 24, 40, 'all'].map((value) => `<option value="${value}" ${this.ensembleLimit === value ? 'selected' : ''}>${value === 'all' ? 'All legal actions' : value}</option>`).join('')}</select></label><label>Search rollout budget<input id="ensemble-rollouts" type="number" min="4" max="1000" step="4" value="${this.ensembleRollouts}"></label></div><small>Every selected model ranks the same shortlist. Select at least two informed models.</small></details>`;
  }

  private ensembleAnalysis(actions: Action[]): string {
    const result = this.ensembleResult;
    if (!result)
      return '<p class="muted compact">Compare strategy predictions on the same legal moves and inspect first-choice votes and disagreement.</p>';
    const describe = (id: string) =>
      describeAction(this.state, result.ranking.find((row) => row.id === id)!.action);
    return `<div class="ensemble-summary"><span class="small-label">${result.leaders.length > 1 ? 'Consensus leaders (tied)' : 'Ensemble recommendation'}</span><h3>${e(leaderNames(result, describe))}</h3>${consensusIndicators(result)}<small>${result.members.length} models · ${result.candidateCount}/${result.legalCount} legal candidates compared · ${result.searchRollouts} search rollouts · ${number(result.elapsedMs, 0)} ms</small></div><div class="recommendations">${result.ranking
      .slice(0, 6)
      .map((row, index) => {
        const matched = actions.findIndex((action) => actionKey(action) === row.id);
        return `<div class="recommendation ensemble-recommendation"><span class="rank">${index + 1}</span><div class="ensemble-move"><strong>${e(describe(row.id))}</strong>${consensusRow(row)}</div>${matched >= 0 && this.controllers[actorId(this.state)] === 'human' ? `<button class="small-button" data-action="${matched}">Play</button>` : ''}</div>`;
      })
      .join(
        '',
      )}</div>${modelBreakdown(result, describe)}<p class="muted compact ensemble-note">Consensus scores use relative ranks. Rank spread and vote splits quantify model disagreement, and search standard errors describe rollout sampling.</p><button id="export-game-ensemble" class="secondary small-button">Export ensemble analysis</button>`;
  }

  private coach(actions: Action[]): string {
    if (this.coachBusy)
      return `<div class="analysis-status"><span class="spinner"></span> ${this.coachPolicy === 'ensemble' ? 'Scoring a common candidate pool with selected models…' : 'Sampling legal continuations…'}</div>`;
    if (this.coachPolicy === 'ensemble') return this.ensembleAnalysis(actions);
    if (!this.recommendations.length)
      return '<p class="muted compact">Compare legal moves with a chosen policy. Monte Carlo search evaluates possible future turns.</p>';
    return `<div class="recommendations">${this.recommendations
      .slice(0, 6)
      .map((row, index) => {
        const matched = actions.findIndex((action) => actionKey(action) === actionKey(row.action));
        return `<div class="recommendation"><span class="rank">${index + 1}</span><span><strong>${e(describeAction(this.state, row.action))}</strong><small>${e(row.label)} · ${number(row.value, 3)}${row.visits !== undefined ? ` · ${row.visits} rollouts${row.uncertainty !== undefined ? ` ± ${number(row.uncertainty, 3)}` : ''}` : ''}</small></span>${matched >= 0 && this.controllers[actorId(this.state)] === 'human' ? `<button class="small-button" data-action="${matched}">Play</button>` : ''}</div>`;
      })
      .join('')}</div>`;
  }

  private playerCards(): string {
    return this.state.players
      .map((player) => {
        const points = score(this.state, player.id),
          active = actorId(this.state) === player.id && this.state.status === 'playing';
        return `<article class="panel player-card ${active ? 'active-seat' : ''}" style="--player:${PLAYER_COLORS[player.id]}"><div class="player-heading"><span class="seat-dot"></span><strong>${e(player.name)}</strong><span class="score">${points}<small>/${this.state.config.targetScore}</small></span></div><div class="progress-line"><i style="width:${Math.min(100, (points / this.state.config.targetScore) * 100)}%"></i></div>${chips(player.inventory, true)}<div class="player-info"><span>Depots ${this.state.sites.filter((site) => site.owner === player.id).length}</span><span>Links ${this.state.routes.filter((route) => route.owner === player.id).length}</span><span>Shipments ${player.shippingPrestige}</span></div><label class="compact">Controller<select data-controller="${player.id}">${controllerOptions(this.controllers[player.id])}</select></label></article>`;
      })
      .join('');
  }

  private render(): void {
    if (!this.root) return;
    const s = this.state,
      actor = actorId(s),
      player = s.players[actor],
      actions = legalActions(s);
    if (s.pendingTrade) this.filter = 'all';
    this.root.innerHTML = `<section class="page-heading"><div><h1>Play the archipelago</h1><p>Establish depots, trade resources and deliver charters in an original modular strategy game.</p></div><div class="toolbar"><button id="configure" class="secondary">New game</button><button id="game-export" class="secondary">Save state</button><label class="button secondary file-label">Load state<input id="game-import" type="file" accept="application/json,.json"></label></div></section>
      ${this.setup()}
      ${this.message ? `<div class="notice error" role="status">${e(this.message)}</div>` : ''}
      ${s.status === 'finished' ? `<div class="victory"><strong>${e(s.winners.map((id) => s.players[id].name).join(' and '))} wins!</strong> ${s.players.map((p) => `${e(p.name)} ${score(s, p.id)}`).join(' · ')}</div>` : ''}
      <div class="game-layout"><section class="panel map-panel"><div class="panel-heading"><div><h2>Archipelago map</h2><p>${s.tiles.length} regions · Round ${s.round}/${s.config.maxRounds} · ${e(WEATHER_NAMES[s.weather])}</p></div><div class="map-turn"><i style="--player:${PLAYER_COLORS[actor]}"></i>${s.status === 'playing' ? e(player.name) : 'Finished'}</div></div><canvas id="game-board" aria-label="Interactive hex map of the original game"></canvas><div class="map-caption"><span>${this.selected === null ? 'Select a region to inspect its resources and network.' : e(selectedTileDescription(s, this.selected))}</span><button class="text-button" id="clear-selection">Clear</button></div><div class="map-legend">${RESOURCE_IDS.map((id) => `<span><i style="--resource:${RESOURCE_COLORS[id]}"></i>${RESOURCE_NAMES[id]}</span>`).join('')}<span><i style="--resource:#86c9e7"></i>Lagoon</span><span>○ Owned depot / level</span></div></section>
      <section class="panel turn-panel"><div class="panel-heading"><div><h2>${s.pendingTrade ? 'Trade response' : player.name === 'You' ? 'Your turn' : `${e(player.name)}’s turn`}</h2><p>${s.status === 'playing' ? `${s.actionPoints} action point${s.actionPoints === 1 ? '' : 's'} remaining` : 'Expedition finished'}</p></div><div class="ap-display">${[0, 1].map((i) => `<i class="${i < s.actionPoints ? 'filled' : ''}"></i>`).join('')}</div></div>
      ${chips(player.inventory)}<div class="micro-info">Current-round harvest potential: ${e(formatResources(expectedIncome(s, actor)))}</div>
      <div class="toolbar turn-toolbar"><button id="ai-step" class="secondary" ${this.controllers[actor] === 'human' || s.status === 'finished' ? 'disabled' : ''}>Advance AI</button><button class="secondary ${this.autoplay ? 'selected' : ''}" id="auto-play" ${s.status === 'finished' ? 'disabled' : ''}>${this.autoplay ? 'Pause AI' : 'Auto-play AI'}</button></div>
      <div class="section-line"><h3>Decision coach</h3><select id="coach-model" aria-label="Coach policy">${coachOptions(this.coachPolicy)}</select><button class="primary small-button" id="recommend" ${this.coachBusy || s.status === 'finished' ? 'disabled' : ''}>Analyze</button>${this.coachBusy ? '<button class="secondary small-button" id="stop-coach">Stop</button>' : ''}</div>${this.ensembleSettings()}${this.coach(actions)}
      <div class="section-line"><h3>Legal actions <small>${actions.length}</small></h3><select id="action-filter" aria-label="Action category">${['all', 'network', 'trade', 'prestige', 'research', 'turn'].map((filter) => `<option value="${filter}" ${filter === this.filter ? 'selected' : ''}>${filter[0].toUpperCase() + filter.slice(1)}</option>`).join('')}</select></div><label class="checkbox-label compact"><input type="checkbox" id="selected-only" ${this.selectedOnly ? 'checked' : ''}> Only selected region</label><div class="action-list">${this.actionList(actions)}</div></section></div>
      <div class="player-grid">${this.playerCards()}</div>
      <div class="three-grid"><section class="panel"><h2>Community orders</h2><p class="muted compact">Spend the indicated resources to earn prestige.</p><div class="orders-list">${s.orders.map((id) => `<div class="order-card"><strong>${ORDERS[id].name}</strong><span class="prestige">+${ORDERS[id].prestige}</span><small>${e(formatResources(ORDERS[id].cost))}</small></div>`).join('')}</div>${s.charters.length ? `<h3>Council charters</h3>${s.charters.map((id) => `<div class="order-card"><strong>${CHARTERS[id].name}</strong><span class="prestige">+${CHARTERS[id].prestige}</span><small>${CHARTERS[id].condition} · ${e(formatResources(CHARTERS[id].cost))}</small></div>`).join('')}` : ''}</section><section class="panel"><h2>Market & modules</h2>${chips(s.market)}<div class="module-status">${s.config.modules.length ? s.config.modules.map((module) => `<span>${MODULE_INFO[module].name}</span>`).join('') : '<span>Base expedition</span>'}</div><p class="muted compact">Market exchange costs vary with supply. Upgrade production and network capacity before committing to expensive deliveries.</p></section><section class="panel"><h2>Expedition log</h2><ol class="event-list">${s.log
        .slice(-12)
        .reverse()
        .map((event) => `<li><small>R${event.round}</small>${e(event.message)}</li>`)
        .join('')}</ol></section></div>`;
    this.bind(actions);
    requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    const canvas = this.root?.querySelector<HTMLCanvasElement>('#game-board');
    if (!canvas) return;
    drawGameBoard(canvas, this.state, this.selected, (id) => {
      this.selected = id;
      this.render();
    });
  }

  private bind(actions: Action[]): void {
    const root = this.root!;
    const setup = element<HTMLDetailsElement>(root, '.setup');
    setup.addEventListener('toggle', () => {
      this.setupOpen = setup.open;
    });
    element(root, '#configure').addEventListener('click', () => {
      setup.open = !setup.open;
      setup.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    element<HTMLSelectElement>(root, '#player-count').addEventListener('change', (event) => {
      const count = Number((event.target as HTMLSelectElement).value);
      root.querySelectorAll<HTMLElement>('[data-setup-seat]').forEach((row) => {
        row.hidden = Number(row.dataset.setupSeat) >= count;
        row.style.display = row.hidden ? 'none' : '';
      });
    });
    element<HTMLFormElement>(root, '#game-setup').addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(event.target as HTMLFormElement),
        count = Number(data.get('count'));
      try {
        const config = {
          players: Array.from({ length: count }, (_, i) => String(data.get(`name${i}`))),
          modules: data.getAll('module') as ModuleId[],
          seed: Number(data.get('seed')),
          targetScore: Number(data.get('target')),
          maxRounds: Number(data.get('rounds')),
        };
        const controllers = Array.from(
          { length: count },
          (_, i) => String(data.get(`policy${i}`)) as Controller,
        );
        this.start(config, controllers);
      } catch (error) {
        this.message = errorMessage(error);
        this.render();
      }
    });
    listen(root, '[data-action]', (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      const action = actions[Number(button.dataset.action)];
      if (action) this.execute(action);
    });
    listen(
      root,
      '[data-controller]',
      (event) => {
        const select = event.currentTarget as HTMLSelectElement;
        this.controllers[Number(select.dataset.controller)] = select.value as Controller;
        this.persist();
        this.render();
        this.queueAI();
      },
      'change',
    );
    element(root, '#ai-step').addEventListener('click', () => this.stepAI());
    element(root, '#auto-play').addEventListener('click', () => {
      if (this.autoplay) this.stopAuto();
      else this.autoplay = true;
      this.render();
      this.queueAI();
    });
    element(root, '#recommend').addEventListener('click', () => this.recommend());
    element<HTMLSelectElement>(root, '#coach-model').addEventListener('change', (event) => {
      this.coachPolicy = (event.target as HTMLSelectElement).value as CoachPolicy;
      this.clearCoach();
      this.render();
    });
    root.querySelector('#stop-coach')?.addEventListener('click', () => {
      this.clearCoach();
      this.render();
    });
    listen(
      root,
      '[data-ensemble-policy]',
      (event) => {
        const input = event.currentTarget as HTMLInputElement;
        const policy = input.dataset.ensemblePolicy as EnsemblePolicyId;
        this.ensembleMembers = ENSEMBLE_POLICIES.filter((id) =>
          id === policy ? input.checked : this.ensembleMembers.includes(id),
        );
        this.clearCoach();
        this.render();
      },
      'change',
    );
    root
      .querySelector<HTMLSelectElement>('#ensemble-candidates')
      ?.addEventListener('change', (event) => {
        const value = (event.currentTarget as HTMLSelectElement).value;
        this.ensembleLimit = value === 'all' ? 'all' : Number(value);
        this.clearCoach();
        this.render();
      });
    root
      .querySelector<HTMLInputElement>('#ensemble-rollouts')
      ?.addEventListener('change', (event) => {
        this.ensembleRollouts = Number((event.currentTarget as HTMLInputElement).value);
        this.clearCoach();
        this.render();
      });
    root.querySelector('#export-game-ensemble')?.addEventListener('click', () => {
      downloadJson('archipelago-ensemble-analysis.json', {
        state: this.state,
        checkpointSource: this.context.modelSource,
        checkpointMetadata: {
          mc: this.context.models.mc.metadata,
          neural: this.context.models.neural.metadata,
        },
        analysis: this.ensembleResult,
      });
    });
    element<HTMLSelectElement>(root, '#action-filter').addEventListener('change', (event) => {
      this.filter = (event.target as HTMLSelectElement).value;
      this.render();
    });
    element<HTMLInputElement>(root, '#selected-only').addEventListener('change', (event) => {
      this.selectedOnly = (event.target as HTMLInputElement).checked;
      this.render();
    });
    element(root, '#clear-selection').addEventListener('click', () => {
      this.selected = null;
      this.render();
    });
    element(root, '#game-export').addEventListener('click', () =>
      downloadJson('archipelago-game.json', { state: this.state, controllers: this.controllers }),
    );
    element<HTMLInputElement>(root, '#game-import').addEventListener('change', async (event) => {
      try {
        const contents = (await readJsonFile(event.target as HTMLInputElement)) as
          Saved | GameState;
        const saved = 'state' in contents ? contents : { state: contents, controllers: [] };
        const state = deserializeGame(JSON.stringify(saved.state));
        const valid =
          Array.isArray(saved.controllers) &&
          saved.controllers.length === state.players.length &&
          saved.controllers.every((id) => id === 'human' || POLICY_IDS.includes(id));
        this.stopAuto();
        this.clearCoach();
        this.state = state;
        this.controllers = valid ? saved.controllers : state.players.map(() => 'human');
        this.selected = null;
        this.message = 'Game state loaded.';
        this.persist();
        this.render();
      } catch (error) {
        this.message = errorMessage(error);
        this.render();
      }
    });
  }
}
