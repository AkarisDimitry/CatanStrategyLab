/** Editable tabletop state, custom recipes, and Monte Carlo advice in the browser. */

import {
  createTableModel,
  deserializeTableModel,
  placementCandidate,
  validateTableModel,
} from '../advisor/index.ts';
import type { AdvisorResult, TableCandidate, TableCell, TableModel } from '../advisor/index.ts';
import type { View } from './context.ts';
import { createWorker } from './context.ts';
import { drawAdvisorBoard } from './board.ts';
import { STUDY_REFERENCES, COMPATIBILITY_URL } from './references.ts';
import {
  downloadJson,
  element,
  errorMessage,
  escapeHtml as e,
  listen,
  loadLocal,
  number,
  pct,
  readJsonFile,
  saveLocal,
} from './dom.ts';

const STORAGE = 'archipelago.table-advisor.v1';
const COLORS = [
  '#adedd0',
  '#a9d6f5',
  '#f6bfce',
  '#f5d7a1',
  '#c8b9ef',
  '#f7bda4',
  '#add3e9',
  '#c4e5a7',
];

export class AdvisorView implements View {
  private root: HTMLElement | null = null;
  private model: TableModel;
  private selected: string | null = null;
  private result: AdvisorResult | null = null;
  private worker: Worker | null = null;
  private busy = false;
  private message = '';

  constructor() {
    try {
      const stored = loadLocal<TableModel>(STORAGE);
      if (!stored) throw new Error('new');
      validateTableModel(stored);
      this.model = stored;
    } catch {
      this.model = createTableModel();
    }
    this.selected = this.model.cells[0]?.id ?? null;
  }
  show(root: HTMLElement): void {
    this.root = root;
    this.render();
  }
  hide(): void {
    this.stop();
    this.root = null;
  }
  resize(): void {
    this.draw();
  }
  setStudyReferences(references: string[]): void {
    this.model.studyReferences = STUDY_REFERENCES.filter((item) =>
      references.includes(item.id),
    ).map((item) => item.id);
    this.save();
    this.render();
  }
  private stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.busy = false;
  }
  private empty(): number[] {
    return this.model.resources.map(() => 0);
  }
  private save(): void {
    saveLocal(STORAGE, this.model);
  }
  private changed(): void {
    this.stop();
    this.result = null;
    this.message = '';
    this.save();
    this.render();
  }
  private uid(prefix: string, existing: readonly { id: string }[]): string {
    let next = 1;
    while (existing.some((item) => item.id === `${prefix}-${next}`)) next++;
    return `${prefix}-${next}`;
  }
  private selectedCell(): TableCell | undefined {
    return this.model.cells.find((cell) => cell.id === this.selected);
  }

  private analyze(): void {
    try {
      validateTableModel(this.model);
      this.stop();
      this.busy = true;
      this.message = '';
      this.render();
      const worker = createWorker();
      this.worker = worker;
      worker.onmessage = ({ data }) => {
        if (worker !== this.worker) return;
        if (data.kind === 'advisor-result') this.result = data.result;
        if (data.kind === 'error') this.message = data.message;
        this.stop();
        this.render();
      };
      worker.onerror = () => {
        this.message = 'The calculation could not finish.';
        this.stop();
        this.render();
      };
      worker.postMessage({ kind: 'advisor', model: this.model });
    } catch (error) {
      this.message = errorMessage(error);
      this.render();
    }
  }

  private resourceVector(values: number[], group: string, index: number, field: string): string {
    return `<div class="recipe-inputs">${this.model.resources.map((resource, r) => `<label title="${e(resource.name)}"><i style="--resource:${resource.color}"></i><span>${e(resource.name)}</span><input type="number" min="0" max="1000" step="1" data-group="${group}" data-index="${index}" data-field="${field}" data-resource="${r}" value="${values[r]}"></label>`).join('')}</div>`;
  }
  private resourceOptions(resource: number | null): string {
    return `<option value="none" ${resource === null ? 'selected' : ''}>Non-producing</option>${this.model.resources.map((r, i) => `<option value="${i}" ${resource === i ? 'selected' : ''}>${e(r.name)}</option>`).join('')}`;
  }
  private eventOptions(event: string): string {
    return `<option value="none" ${event === 'none' ? 'selected' : ''}>Never</option><option value="always" ${event === 'always' ? 'selected' : ''}>Every period</option>${this.model.events.map((item) => `<option value="${e(item.id)}" ${event === item.id ? 'selected' : ''}>${e(item.label)}</option>`).join('')}`;
  }

  private resources(): string {
    return `<section class="panel"><div class="section-line"><h2>Resources and current stock</h2><button class="secondary small-button" id="add-resource" ${this.model.resources.length >= 8 ? 'disabled' : ''}>Add resource</button></div><div class="editor-resource-grid">${this.model.resources.map((resource, index) => `<div class="editor-resource" style="--resource:${resource.color}"><label>Resource <input data-group="resource" data-index="${index}" data-field="name" maxlength="32" value="${e(resource.name)}"></label><label>Stock <input type="number" min="0" max="1000" data-group="inventory" data-index="${index}" value="${this.model.inventory[index]}"></label><label class="color-label">Color <input type="color" data-group="resource" data-index="${index}" data-field="color" value="${resource.color}"></label><button class="text-button danger" data-remove-resource="${index}" ${this.model.resources.length === 1 ? 'disabled' : ''}>Remove</button></div>`).join('')}</div></section>`;
  }

  private events(): string {
    const total = this.model.events.reduce((sum, event) => sum + event.weight, 0);
    return `<section class="panel"><div class="section-line"><h2>Production events</h2><button class="secondary small-button" id="add-event" ${this.model.events.length >= 32 ? 'disabled' : ''}>Add event</button></div><p class="muted compact">Enter the relative weights from your own rules. Cells assigned to the same event produce together.</p><div class="event-editor">${this.model.events.map((event, index) => `<div class="event-row"><label>Event<input data-group="event" data-index="${index}" data-field="label" value="${e(event.label)}"></label><label>Weight<input type="number" min="0" step="0.1" max="1000000" data-group="event" data-index="${index}" data-field="weight" value="${event.weight}"></label><span class="probability">${total > 0 ? pct(event.weight / total, 1) : '—'}</span><button class="text-button danger" data-remove-event="${index}" ${this.model.events.length === 1 ? 'disabled' : ''}>Remove</button></div>`).join('')}</div></section>`;
  }

  private cellEditor(): string {
    const cell = this.selectedCell();
    if (!cell) return '<p class="muted">Select a region or add a new cell.</p>';
    return `<div class="form-grid two cell-form"><label>Region label<input data-group="cell" data-field="label" value="${e(cell.label)}"></label><label>Occupant / owner<input data-group="cell" data-field="owner" value="${e(cell.owner)}"></label><label>Axial q<input type="number" min="-12" max="12" data-group="cell" data-field="q" value="${cell.q}"></label><label>Axial r<input type="number" min="-12" max="12" data-group="cell" data-field="r" value="${cell.r}"></label><label>Produced resource<select data-group="cell" data-field="resource">${this.resourceOptions(cell.resource)}</select></label><label>Trigger event<select data-group="cell" data-field="event">${this.eventOptions(cell.event)}</select></label><label>Your productive units<input type="number" min="0" max="20" data-group="cell" data-field="units" value="${cell.units}"></label><label>Yield per unit<input type="number" min="0" max="20" data-group="cell" data-field="yield" value="${cell.yield}"></label></div><label class="checkbox-label"><input type="checkbox" data-group="cell" data-field="blocked" ${cell.blocked ? 'checked' : ''}> This cell is blocked from production</label><div class="toolbar"><button class="secondary small-button" id="candidate-placement" ${cell.resource === null ? 'disabled' : ''}>Compare developing this region</button><button class="text-button danger" id="remove-cell">Remove region</button></div>`;
  }

  private goals(): string {
    return `<section class="panel"><div class="section-line"><h2>Goals and priorities</h2><button class="secondary small-button" id="add-goal">Add goal</button></div><p class="muted compact">Order goals by importance. The first goal is the reported primary success probability; each completed recipe spends its resources.</p><label class="checkbox-label"><input type="checkbox" data-group="settings" data-field="reservePrimary" ${this.model.reservePrimary ? 'checked' : ''}> Reserve stock for the first goal until it is completed</label>${this.model.goals.map((goal, i) => `<div class="editable-card"><div class="editor-title"><label>${i === 0 ? 'Primary goal' : 'Goal'}<input data-group="goal" data-index="${i}" data-field="name" value="${e(goal.name)}"></label><label>Utility<input type="number" min="0" step="0.5" data-group="goal" data-index="${i}" data-field="value" value="${goal.value}"></label><label>Maximum completions<input type="number" min="1" max="20" data-group="goal" data-index="${i}" data-field="maxCompletions" value="${goal.maxCompletions}"></label><button class="text-button" data-goal-up="${i}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="text-button danger" data-remove-goal="${i}">Remove</button></div>${this.resourceVector(goal.cost, 'goal', i, 'cost')}</div>`).join('')}</section>`;
  }

  private candidates(): string {
    return `<section class="panel"><div class="section-line"><h2>Legal candidate decisions</h2><button class="secondary small-button" id="add-candidate">Add option</button></div><p class="muted compact">Set the costs, gains and production changes for moves allowed at your table. Waiting is always evaluated.</p>${this.model.candidates.map((candidate, index) => `<div class="editable-card"><div class="editor-title"><label>Option name<input data-group="candidate" data-index="${index}" data-field="name" value="${e(candidate.name)}"></label><label>Immediate utility<input type="number" step="0.5" data-group="candidate" data-index="${index}" data-field="value" value="${candidate.value}"></label><label>Success %<input type="number" min="0" max="100" step="1" data-group="candidate" data-index="${index}" data-field="successProbability" value="${Math.round((candidate.successProbability ?? 1) * 100)}"></label><button class="text-button danger" data-remove-candidate="${index}">Remove</button></div><div class="candidate-vectors"><div><h4>Spend</h4>${this.resourceVector(candidate.cost, 'candidate', index, 'cost')}</div><div><h4>Receive</h4>${this.resourceVector(candidate.gain, 'candidate', index, 'gain')}</div></div>${candidate.changes.map((change, ci) => `<div class="change-row"><label>Region<select data-group="change" data-index="${index}" data-change="${ci}" data-field="cell">${this.model.cells.map((cell) => `<option value="${e(cell.id)}" ${cell.id === change.cell ? 'selected' : ''}>${e(cell.label || cell.id)}</option>`).join('')}</select></label><label>Units Δ<input type="number" min="-20" max="20" data-group="change" data-index="${index}" data-change="${ci}" data-field="unitsDelta" value="${change.unitsDelta}"></label><label>Yield Δ<input type="number" min="-20" max="20" data-group="change" data-index="${index}" data-change="${ci}" data-field="yieldDelta" value="${change.yieldDelta}"></label><label>Production status<select data-group="change" data-index="${index}" data-change="${ci}" data-field="blocked"><option value="keep" ${change.blocked === undefined ? 'selected' : ''}>Keep</option><option value="on" ${change.blocked === false ? 'selected' : ''}>Enabled</option><option value="off" ${change.blocked === true ? 'selected' : ''}>Blocked</option></select></label><button class="text-button danger" data-remove-change="${index}:${ci}">Remove</button></div>`).join('')}<button class="text-button" data-add-change="${index}" ${!this.model.cells.length ? 'disabled' : ''}>+ Production change</button></div>`).join('')}</section>`;
  }

  private ranking(): string {
    if (this.busy)
      return '<div class="analysis-status"><span class="spinner"></span> Sampling the shared production events…</div>';
    if (!this.result)
      return '<div class="empty"><strong>Ready to evaluate your table.</strong><p>Enter stock, event weights, priorities and candidate decisions, then analyze.</p></div>';
    const available = this.result.ranking.filter((row) => row.available);
    const best = available[0];
    return `<div class="advice-best"><span class="small-label">Recommended option</span><h3>${e(best.name)}</h3><strong>${number(best.score, 2)}</strong><span>Risk-adjusted utility</span><div class="advice-metrics"><div><small>Expected value</small><b>${number(best.meanValue, 2)}</b></div><div><small>${this.result.primaryGoal ? 'Primary goal chance' : 'Goal chance'}</small><b>${pct(best.primaryProbability, 1)}</b></div><div><small>Completion period</small><b>${best.meanCompletionTurn === null ? '—' : number(best.meanCompletionTurn, 1)}</b></div></div></div><div class="ranking-list">${this.result.ranking.map((row, index) => `<article class="option-result ${index === 0 ? 'best' : ''}"><div><strong>${index + 1}. ${e(row.name)}</strong>${row.available ? `<b>${number(row.score, 2)}</b>` : '<span>Unavailable</span>'}</div>${row.available ? `<div class="result-bar"><i style="width:${Math.max(0, Math.min(100, row.primaryProbability * 100))}%"></i></div><small>Primary goal ${pct(row.primaryProbability, 1)}${row.attemptSuccessRate < 0.999 ? ` · move success ${pct(row.attemptSuccessRate, 1)}` : ''} · mean ${number(row.meanValue, 2)} ± ${number(row.standardError, 2)} SE · 10–90% range ${number(row.lowerDecile, 1)}–${number(row.upperDecile, 1)}</small><div class="production-inline">${row.expectedProduction.map((yieldValue, i) => `<span style="color:${this.model.resources[i].color}">${e(this.model.resources[i].name)} +${number(yieldValue, 2)}</span>`).join('')}</div>` : `<small>${e(row.reason)}</small>`}</article>`).join('')}</div><p class="muted compact">${this.result.trials.toLocaleString()} shared trials per candidate · ${this.result.horizon} periods · ${number(this.result.elapsedMs, 0)} ms. Score = expected utility + 0.02 × remaining units − risk preference × outcome deviation.</p>`;
  }

  private render(): void {
    if (!this.root) return;
    this.root.innerHTML = `<section class="page-heading"><div><h1>Tabletop decision advisor</h1><p>Enter the board, production events, stock and moves from your table. Compare their consequences through Monte Carlo simulation.</p></div><div class="toolbar"><button class="secondary" id="table-export">Export state</button><label class="button secondary file-label">Import state<input id="table-import" type="file" accept="application/json,.json"></label><button class="text-button" id="reset-table">Example</button></div></section>${this.message ? `<div class="notice error" role="status">${e(this.message)}</div>` : ''}
    ${
      this.model.studyReferences?.length
        ? `<div class="notice"><strong>Selected tabletop study references</strong><div class="toolbar">${STUDY_REFERENCES.filter(
            (item) => this.model.studyReferences?.includes(item.id),
          )
            .map(
              (item) => `<a href="${item.url}" target="_blank" rel="noopener">${item.name} ↗</a>`,
            )
            .join(
              '',
            )}<a href="${COMPATIBILITY_URL}" target="_blank" rel="noopener">Compatibility ↗</a></div><small>Use your chosen physical rulebooks to enter legal moves and production probabilities below.</small></div>`
        : ''
    }
    <div class="advisor-layout"><section class="panel map-panel"><div class="panel-heading"><div><h2>Editable table map</h2><p>${this.model.cells.length} regions · click a cell to edit its production</p></div><div class="toolbar"><button class="secondary small-button" id="add-cell">Add region</button><button class="secondary small-button" id="blank-grid">Blank grid</button></div></div><canvas id="advisor-board" aria-label="Editable tabletop board map"></canvas><div class="cell-editor">${this.cellEditor()}</div></section>
    <section class="panel advisor-ranking"><div class="panel-heading"><div><h2>Decision analysis</h2><p>Correlated production and user-defined recipes.</p></div><button class="primary" id="analyze" ${this.busy ? 'disabled' : ''}>${this.busy ? 'Analyzing…' : 'Analyze options'}</button></div><div class="form-grid two compact"><label>Future periods<input data-group="settings" data-field="horizon" type="number" min="1" max="40" value="${this.model.horizon}"></label><label>MC trials<input data-group="settings" data-field="samples" type="number" min="100" max="50000" value="${this.model.samples}"></label><label>Risk preference<input data-group="settings" data-field="riskAversion" type="number" min="0" max="5" step="0.05" value="${this.model.riskAversion}"></label><label>Seed<input data-group="settings" data-field="seed" type="number" value="${this.model.seed}"></label></div><div id="advisor-results">${this.ranking()}</div></section></div>
    <div class="two-grid tabletop-inputs">${this.resources()}${this.events()}</div><div class="two-grid tabletop-inputs">${this.goals()}${this.candidates()}</div><div class="notice"><strong>Use with your physical table.</strong> Record the events, production ownership, resources and candidate moves allowed by the edition or scenario you are playing. The advisor simulates those inputs locally. Official external rulebook links are available in Learn.</div>`;
    this.bind();
    requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    const canvas = this.root?.querySelector<HTMLCanvasElement>('#advisor-board');
    if (canvas)
      drawAdvisorBoard(canvas, this.model, this.selected, (id) => {
        this.selected = id;
        this.render();
      });
  }

  private edit(input: HTMLInputElement | HTMLSelectElement): void {
    const group = input.dataset.group,
      index = Number(input.dataset.index),
      field = input.dataset.field ?? '',
      resource = Number(input.dataset.resource),
      numeric = input.type === 'number';
    const value = numeric ? Number(input.value) : input.value;
    if (group === 'resource') {
      const item = this.model.resources[index];
      if (field === 'name') item.name = String(value);
      else if (field === 'color') item.color = String(value);
    } else if (group === 'inventory') this.model.inventory[index] = Number(value);
    else if (group === 'event') {
      const event = this.model.events[index];
      if (field === 'label') event.label = String(value);
      else event.weight = Number(value);
    } else if (group === 'cell') {
      const cell = this.selectedCell();
      if (!cell) return;
      switch (field) {
        case 'label':
          cell.label = String(value);
          break;
        case 'owner':
          cell.owner = String(value);
          break;
        case 'q':
          cell.q = Number(value);
          break;
        case 'r':
          cell.r = Number(value);
          break;
        case 'resource':
          cell.resource = value === 'none' ? null : Number(value);
          break;
        case 'event':
          cell.event = String(value);
          break;
        case 'units':
          cell.units = Number(value);
          break;
        case 'yield':
          cell.yield = Number(value);
          break;
        case 'blocked':
          cell.blocked = (input as HTMLInputElement).checked;
          break;
      }
    } else if (group === 'goal') {
      const goal = this.model.goals[index];
      if (field === 'cost') goal.cost[resource] = Number(value);
      else if (field === 'name') goal.name = String(value);
      else if (field === 'value') goal.value = Number(value);
      else if (field === 'maxCompletions') goal.maxCompletions = Number(value);
    } else if (group === 'candidate') {
      const candidate = this.model.candidates[index];
      if (field === 'cost' || field === 'gain') candidate[field][resource] = Number(value);
      else if (field === 'name') candidate.name = String(value);
      else if (field === 'value') candidate.value = Number(value);
      else if (field === 'successProbability') candidate.successProbability = Number(value) / 100;
    } else if (group === 'change') {
      const change = this.model.candidates[index].changes[Number(input.dataset.change)];
      if (field === 'cell') change.cell = String(value);
      else if (field === 'unitsDelta') change.unitsDelta = Number(value);
      else if (field === 'yieldDelta') change.yieldDelta = Number(value);
      else if (field === 'blocked') change.blocked = value === 'keep' ? undefined : value === 'off';
    } else if (group === 'settings') {
      if (field === 'reservePrimary')
        this.model.reservePrimary = (input as HTMLInputElement).checked;
      if (
        field === 'horizon' ||
        field === 'samples' ||
        field === 'riskAversion' ||
        field === 'seed'
      )
        this.model[field] = Number(value);
    }
    // Preserve focus as a user enters several fields at a real table. Structural
    // edits and analysis rebuild the full view; ordinary input changes update it in place.
    this.stop();
    this.result = null;
    this.message = '';
    this.save();
    if (this.root) {
      const results = this.root.querySelector('#advisor-results');
      if (results) results.innerHTML = this.ranking();
      const analyze = this.root.querySelector<HTMLButtonElement>('#analyze');
      if (analyze) {
        analyze.disabled = false;
        analyze.textContent = 'Analyze options';
      }
      const probabilities = this.root.querySelectorAll('.probability');
      const sum = this.model.events.reduce((total, event) => total + event.weight, 0);
      probabilities.forEach((node, index) => {
        node.textContent = sum > 0 ? pct(this.model.events[index].weight / sum, 1) : '—';
      });
      const placement = this.root.querySelector<HTMLButtonElement>('#candidate-placement');
      if (placement) placement.disabled = this.selectedCell()?.resource === null;
      this.draw();
    }
  }

  private removeResource(index: number): void {
    this.model.resources.splice(index, 1);
    this.model.inventory.splice(index, 1);
    this.model.goals.forEach((goal) => goal.cost.splice(index, 1));
    this.model.candidates.forEach((candidate) => {
      candidate.cost.splice(index, 1);
      candidate.gain.splice(index, 1);
    });
    this.model.cells.forEach((cell) => {
      if (cell.resource === index) cell.resource = null;
      else if (cell.resource !== null && cell.resource > index) cell.resource--;
    });
    this.changed();
  }
  private addCell(): void {
    const used = new Set(this.model.cells.map((cell) => `${cell.q},${cell.r}`));
    let location: [number, number] | null = null;
    for (let radius = 0; radius <= 8 && !location; radius++)
      for (let q = -radius; q <= radius && !location; q++)
        for (let r = -radius; r <= radius; r++)
          if (
            Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= radius &&
            !used.has(`${q},${r}`)
          ) {
            location = [q, r];
            break;
          }
    if (!location || this.model.cells.length >= 150) return;
    const id = this.uid('cell', this.model.cells);
    this.model.cells.push({
      id,
      q: location[0],
      r: location[1],
      label: `Region ${this.model.cells.length + 1}`,
      resource: null,
      event: 'none',
      owner: 'Unclaimed',
      units: 0,
      yield: 1,
      blocked: false,
    });
    this.selected = id;
    this.changed();
  }
  private removeCell(id: string): void {
    this.model.cells = this.model.cells.filter((cell) => cell.id !== id);
    this.model.candidates.forEach((candidate) => {
      candidate.changes = candidate.changes.filter((change) => change.cell !== id);
    });
    this.selected = this.model.cells[0]?.id ?? null;
    this.changed();
  }
  private addCandidate(): void {
    this.model.candidates.push({
      id: this.uid('option', this.model.candidates),
      name: 'New legal option',
      cost: this.empty(),
      gain: this.empty(),
      value: 0,
      changes: [],
    });
    this.changed();
  }

  private bind(): void {
    const root = this.root!;
    listen(
      root,
      '[data-group]',
      (event) => this.edit(event.currentTarget as HTMLInputElement | HTMLSelectElement),
      'change',
    );
    element(root, '#analyze').addEventListener('click', () => this.analyze());
    element(root, '#add-cell').addEventListener('click', () => this.addCell());
    element(root, '#blank-grid').addEventListener('click', () => {
      if (
        this.model.cells.length &&
        !window.confirm('Replace the current cells with a blank editable hex grid?')
      )
        return;
      const cells: TableCell[] = [];
      for (let q = -2; q <= 2; q++)
        for (let r = -2; r <= 2; r++)
          if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 2)
            cells.push({
              id: `cell-${cells.length + 1}`,
              q,
              r,
              label: `Region ${cells.length + 1}`,
              resource: null,
              event: 'none',
              owner: 'Unclaimed',
              units: 0,
              yield: 1,
              blocked: false,
            });
      this.model.cells = cells;
      this.model.candidates.forEach((candidate) => {
        candidate.changes = [];
      });
      this.selected = cells[0].id;
      this.changed();
    });
    root.querySelector('#remove-cell')?.addEventListener('click', () => {
      if (this.selected) this.removeCell(this.selected);
    });
    root.querySelector('#candidate-placement')?.addEventListener('click', () => {
      if (this.selected) {
        try {
          this.model.candidates.push(
            placementCandidate(
              this.model,
              this.uid('option', this.model.candidates),
              this.selected,
              this.empty(),
            ),
          );
          this.changed();
        } catch (error) {
          this.message = errorMessage(error);
          this.render();
        }
      }
    });
    element(root, '#add-resource').addEventListener('click', () => {
      const index = this.model.resources.length;
      let name = `Resource ${index + 1}`;
      while (this.model.resources.some((resource) => resource.name === name)) name += '+';
      this.model.resources.push({ name, color: COLORS[index] });
      this.model.inventory.push(0);
      this.model.goals.forEach((goal) => goal.cost.push(0));
      this.model.candidates.forEach((candidate) => {
        candidate.cost.push(0);
        candidate.gain.push(0);
      });
      this.changed();
    });
    listen(root, '[data-remove-resource]', (event) =>
      this.removeResource(Number((event.currentTarget as HTMLElement).dataset.removeResource)),
    );
    element(root, '#add-event').addEventListener('click', () => {
      const id = this.uid('event', this.model.events);
      this.model.events.push({ id, label: `Event ${this.model.events.length + 1}`, weight: 1 });
      this.changed();
    });
    listen(root, '[data-remove-event]', (event) => {
      const index = Number((event.currentTarget as HTMLElement).dataset.removeEvent),
        id = this.model.events[index].id;
      this.model.events.splice(index, 1);
      this.model.cells.forEach((cell) => {
        if (cell.event === id) cell.event = 'none';
      });
      this.changed();
    });
    element(root, '#add-goal').addEventListener('click', () => {
      this.model.goals.push({
        id: this.uid('goal', this.model.goals),
        name: `Goal ${this.model.goals.length + 1}`,
        cost: this.empty(),
        value: 1,
        maxCompletions: 1,
      });
      this.changed();
    });
    listen(root, '[data-remove-goal]', (event) => {
      this.model.goals.splice(Number((event.currentTarget as HTMLElement).dataset.removeGoal), 1);
      this.changed();
    });
    listen(root, '[data-goal-up]', (event) => {
      const i = Number((event.currentTarget as HTMLElement).dataset.goalUp);
      if (i > 0) {
        [this.model.goals[i - 1], this.model.goals[i]] = [
          this.model.goals[i],
          this.model.goals[i - 1],
        ];
        this.changed();
      }
    });
    element(root, '#add-candidate').addEventListener('click', () => this.addCandidate());
    listen(root, '[data-remove-candidate]', (event) => {
      this.model.candidates.splice(
        Number((event.currentTarget as HTMLElement).dataset.removeCandidate),
        1,
      );
      this.changed();
    });
    listen(root, '[data-add-change]', (event) => {
      const index = Number((event.currentTarget as HTMLElement).dataset.addChange);
      const candidate: TableCandidate = this.model.candidates[index];
      const cell = this.model.cells.find(
        (item) => !candidate.changes.some((change) => change.cell === item.id),
      );
      if (cell) {
        candidate.changes.push({ cell: cell.id, unitsDelta: 1, yieldDelta: 0 });
        this.changed();
      }
    });
    listen(root, '[data-remove-change]', (event) => {
      const [index, change] = String((event.currentTarget as HTMLElement).dataset.removeChange)
        .split(':')
        .map(Number);
      this.model.candidates[index].changes.splice(change, 1);
      this.changed();
    });
    element(root, '#table-export').addEventListener('click', () =>
      downloadJson('tabletop-decision-state.json', this.model),
    );
    element(root, '#reset-table').addEventListener('click', () => {
      if (window.confirm('Restore the original example table?')) {
        this.model = createTableModel();
        this.selected = this.model.cells[0]?.id ?? null;
        this.changed();
      }
    });
    element<HTMLInputElement>(root, '#table-import').addEventListener('change', async (event) => {
      try {
        this.model = deserializeTableModel(
          JSON.stringify(await readJsonFile(event.target as HTMLInputElement)),
        );
        this.selected = this.model.cells[0]?.id ?? null;
        this.changed();
      } catch (error) {
        this.message = errorMessage(error);
        this.render();
      }
    });
  }
}
