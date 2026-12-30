/** Animated replay of a committed, actual all-module simulation. */

import { WEATHER_NAMES, score, validateState } from '../engine/index.ts';
import type { GameEvent, GameState } from '../engine/index.ts';
import type { View } from './context.ts';
import { drawGameBoard, PLAYER_COLORS, selectedTileDescription } from './board.ts';
import { downloadJson, element, errorMessage, escapeHtml as e, pageUrl } from './dom.ts';

interface Demo {
  lineup: string[];
  seed: number;
  winners: number[];
  scores: number[];
  rounds: number;
  steps: number;
  frames: GameState[];
  log: GameEvent[];
}

export class ReplayView implements View {
  private root: HTMLElement | null = null;
  private demo: Demo | null = null;
  private frame = 0;
  private timer: number | null = null;
  private selected: number | null = null;
  private message = '';
  show(root: HTMLElement): void {
    this.root = root;
    this.render();
    if (!this.demo) void this.load();
  }
  hide(): void {
    this.pause();
    this.root = null;
  }
  resize(): void {
    this.draw();
  }
  private async load(): Promise<void> {
    try {
      const response = await fetch(pageUrl('examples/demo.json'));
      if (!response.ok) throw new Error('The committed replay is unavailable.');
      const demo = (await response.json()) as Demo;
      if (!demo.frames.length) throw new Error('Empty replay');
      validateState(demo.frames[0]);
      validateState(demo.frames.at(-1)!);
      this.demo = demo;
      this.render();
    } catch (error) {
      this.message = errorMessage(error);
      this.render();
    }
  }
  private pause(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }
  private play(): void {
    if (!this.demo) return;
    if (this.timer !== null) {
      this.pause();
      this.render();
      return;
    }
    if (this.frame >= this.demo.frames.length - 1) this.frame = 0;
    this.timer = window.setInterval(() => {
      if (!this.demo || this.frame >= this.demo.frames.length - 1) {
        this.pause();
        this.render();
        return;
      }
      this.frame++;
      this.render();
    }, 350);
    this.render();
  }
  private draw(): void {
    const canvas = this.root?.querySelector<HTMLCanvasElement>('#replay-board');
    if (canvas && this.demo)
      drawGameBoard(canvas, this.demo.frames[this.frame], this.selected, (id) => {
        this.selected = id;
        this.render();
      });
  }
  private render(): void {
    if (!this.root) return;
    if (!this.demo) {
      this.root.innerHTML = `<section class="page-heading"><div><h1>Simulation replay and results</h1><p>${e(this.message || 'Loading the actual recorded match…')}</p></div></section>`;
      return;
    }
    const demo = this.demo,
      s = demo.frames[this.frame];
    this.root.innerHTML = `<section class="page-heading"><div><h1>Simulation replay and results</h1><p>Actual all-module match with seed ${demo.seed}, ${demo.steps} decisions and ${demo.rounds} rounds.</p></div><button class="secondary" id="export-replay">Export recorded match</button></section><div class="game-layout"><section class="panel map-panel"><div class="panel-heading"><div><h2>Replay the network</h2><p>Round ${s.round} · decision ${s.steps}/${demo.steps} · ${WEATHER_NAMES[s.weather]}</p></div><button class="primary" id="toggle-replay">${this.timer === null ? 'Play replay' : 'Pause replay'}</button></div><canvas id="replay-board" aria-label="Recorded original game board"></canvas><div class="replay-control"><input id="replay-frame" type="range" min="0" max="${demo.frames.length - 1}" value="${this.frame}" aria-label="Replay position"><span>${this.frame + 1}/${demo.frames.length}</span></div><p class="muted compact">${this.selected === null ? 'Inspect any recorded region.' : e(selectedTileDescription(s, this.selected))}</p></section><section class="panel"><h2>Recorded standings</h2>${s.players.map((p, index) => `<div class="standing"><div><span><i class="seat-dot" style="--player:${PLAYER_COLORS[index]}"></i>${e(p.name)} · ${e(demo.lineup[index])}</span><strong>${score(s, index)}</strong></div><div class="standing-bar"><i style="width:${Math.min(100, (score(s, index) / s.config.targetScore) * 100)}%;background:${PLAYER_COLORS[index]}"></i></div></div>`).join('')}<h3>Most recent decisions</h3><ol class="event-list">${demo.log
      .filter((event) => event.step <= s.steps)
      .slice(-12)
      .reverse()
      .map((event) => `<li><small>R${event.round}</small>${e(event.message)}</li>`)
      .join(
        '',
      )}</ol></section></div><section class="panel"><h2>Measured model and simulation gallery</h2><img class="gallery-image" src="${pageUrl('examples/strategy_dashboard.png')}" alt="Actual self-play training and held-out tournament measurements"><img class="gallery-image" src="${pageUrl('examples/advisor_dashboard.png')}" alt="Monte Carlo decision analysis and recorded original game statistics"><img class="gallery-image" src="${pageUrl('examples/expedition.gif')}" alt="Animation of actual original simulation snapshots" loading="lazy"></section>`;
    element(this.root, '#toggle-replay').addEventListener('click', () => this.play());
    element<HTMLInputElement>(this.root, '#replay-frame').addEventListener('change', (event) => {
      this.pause();
      this.frame = Number((event.target as HTMLInputElement).value);
      this.render();
    });
    element(this.root, '#export-replay').addEventListener('click', () =>
      downloadJson('archipelago-recorded-match.json', demo),
    );
    requestAnimationFrame(() => this.draw());
  }
}
