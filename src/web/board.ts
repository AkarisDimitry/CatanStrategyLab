/** Original canvas-rendered map, network links and editable tabletop hex cells. */

import { REGIONS, RESOURCE_NAMES, siteAt } from '../engine/index.ts';
import type { GameState } from '../engine/index.ts';
import type { TableModel } from '../advisor/index.ts';

export const RESOURCE_COLORS = ['#a6e3c8', '#a9c9f5', '#f7d89d', '#d6baf5'];
export const PLAYER_COLORS = ['#82e5d2', '#f3a8cb', '#a5bbff', '#f5c17d', '#b7e49a', '#d2aef8'];
const WATER = '#86c9e7';
const DARK = '#122338';

interface HexLayout<T> {
  cell: T;
  x: number;
  y: number;
  size: number;
}
type Cell = { q: number; r: number };

function canvasContext(canvas: HTMLCanvasElement): {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
} {
  const bounds = canvas.getBoundingClientRect(),
    dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(260, bounds.width),
    height = Math.max(220, bounds.height);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return { ctx, width, height };
}

function hexLayout<T extends Cell>(
  cells: readonly T[],
  width: number,
  height: number,
): HexLayout<T>[] {
  if (!cells.length) return [];
  const normalized = cells.map((cell) => ({
    cell,
    x: Math.sqrt(3) * (cell.q + cell.r / 2),
    y: 1.5 * cell.r,
  }));
  const minX = Math.min(...normalized.map((p) => p.x)) - Math.sqrt(3) / 2,
    maxX = Math.max(...normalized.map((p) => p.x)) + Math.sqrt(3) / 2;
  const minY = Math.min(...normalized.map((p) => p.y)) - 1,
    maxY = Math.max(...normalized.map((p) => p.y)) + 1;
  const size = Math.min((width - 35) / (maxX - minX), (height - 32) / (maxY - minY));
  return normalized.map((p) => ({
    cell: p.cell,
    x: width / 2 + (p.x - (minX + maxX) / 2) * size,
    y: height / 2 + (p.y - (minY + maxY) / 2) * size,
    size,
  }));
}

function hex(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = ((60 * i - 30) * Math.PI) / 180,
      px = x + size * Math.cos(angle),
      py = y + size * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function alpha(color: string, value: number): string {
  return /^#[0-9a-f]{6}$/i.test(color)
    ? `${color}${Math.round(value * 255)
        .toString(16)
        .padStart(2, '0')}`
    : color;
}

function background(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const gradient = ctx.createRadialGradient(
    width * 0.47,
    height * 0.43,
    20,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.7,
  );
  gradient.addColorStop(0, '#263c55');
  gradient.addColorStop(1, DARK);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#9ab1c415';
  for (let x = 12; x < width; x += 27)
    for (let y = 12; y < height; y += 27) {
      ctx.beginPath();
      ctx.arc(x, y, 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
}

function icon(
  ctx: CanvasRenderingContext2D,
  resource: number | null,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.strokeStyle = color;
  ctx.fillStyle = alpha(color, 0.5);
  ctx.lineWidth = 0.09;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (resource === null) {
    for (let j = -1; j <= 1; j++) {
      ctx.beginPath();
      ctx.moveTo(-0.7, j * 0.43);
      ctx.bezierCurveTo(-0.34, j * 0.43 - 0.32, 0.34, j * 0.43 + 0.32, 0.7, j * 0.43);
      ctx.stroke();
    }
  } else if (resource === 0) {
    for (const direction of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0.75);
      ctx.quadraticCurveTo(direction * 0.58, 0.04, direction * 0.64, -0.67);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(direction * 0.35, -0.13, 0.32, 0.17, direction * -0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 0.65);
    ctx.lineTo(0, -0.85);
    ctx.stroke();
  } else if (resource === 1) {
    ctx.beginPath();
    ctx.moveTo(0, -0.75);
    ctx.lineTo(0.72, -0.12);
    ctx.lineTo(0.32, 0.72);
    ctx.lineTo(-0.62, 0.46);
    ctx.lineTo(-0.75, -0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -0.75);
    ctx.lineTo(0.32, 0.72);
    ctx.lineTo(-0.75, -0.2);
    ctx.lineTo(0.72, -0.12);
    ctx.stroke();
  } else if (resource === 2) {
    ctx.beginPath();
    ctx.moveTo(0, 0.73);
    ctx.lineTo(0, -0.76);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * 0.3, -0.54 + i * 0.4, 0.29, 0.14, side * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else if (resource === 3) {
    ctx.beginPath();
    ctx.moveTo(0.11, -0.9);
    ctx.lineTo(-0.59, 0.1);
    ctx.lineTo(-0.06, 0.1);
    ctx.lineTo(-0.3, 0.89);
    ctx.lineTo(0.7, -0.25);
    ctx.lineTo(0.12, -0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, 0.69, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function clickCell<T>(
  canvas: HTMLCanvasElement,
  positions: HexLayout<T>[],
  select: (cell: T) => void,
) {
  canvas.onclick = (event) => {
    const bounds = canvas.getBoundingClientRect(),
      x = event.clientX - bounds.left,
      y = event.clientY - bounds.top;
    let nearest: HexLayout<T> | null = null,
      best = Infinity;
    for (const position of positions) {
      const distance = Math.hypot(x - position.x, y - position.y);
      if (distance < best) {
        nearest = position;
        best = distance;
      }
    }
    if (nearest && best <= nearest.size * 0.99) select(nearest.cell);
  };
}

export function drawGameBoard(
  canvas: HTMLCanvasElement,
  state: GameState,
  selected: number | null,
  onSelect: (id: number) => void,
): void {
  const { ctx, width, height } = canvasContext(canvas);
  background(ctx, width, height);
  const positions = hexLayout(state.tiles, width, height),
    byId = new Map(positions.map((p) => [p.cell.id, p]));
  for (const p of positions) {
    const tile = p.cell,
      visible = tile.surveyed || tile.resource === null;
    const tint =
      tile.resource === null ? WATER : visible ? RESOURCE_COLORS[tile.resource] : '#a9b5c9';
    hex(ctx, p.x, p.y, p.size - 1.8);
    const gradient = ctx.createLinearGradient(
      p.x - p.size,
      p.y - p.size,
      p.x + p.size,
      p.y + p.size,
    );
    gradient.addColorStop(0, alpha(tint, tile.resource === null ? 0.25 : 0.48));
    gradient.addColorStop(1, alpha(tint, tile.resource === null ? 0.08 : 0.12));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = tile.id === selected ? '#fff3d3' : alpha(tint, 0.62);
    ctx.lineWidth = tile.id === selected ? 3 : 1.15;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ecf3fd';
    ctx.font = `${Math.max(9, p.size * 0.23)}px system-ui`;
    ctx.fillText(String(tile.id + 1), p.x, p.y - p.size * 0.64);
    if (!visible) {
      ctx.fillStyle = '#e0eaf9';
      ctx.font = `bold ${Math.max(16, p.size * 0.57)}px system-ui`;
      ctx.fillText('?', p.x, p.y);
    } else {
      icon(ctx, tile.resource, p.x, p.y - p.size * 0.05, p.size * 0.32, tint);
      if (tile.resource !== null) {
        for (let i = 0; i < tile.richness; i++) {
          ctx.fillStyle = tint;
          ctx.beginPath();
          ctx.arc(
            p.x + (i - (tile.richness - 1) / 2) * p.size * 0.22,
            p.y + p.size * 0.45,
            p.size * 0.065,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
  }
  for (const route of state.routes) {
    const a = byId.get(route.a)!,
      b = byId.get(route.b)!;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(4, a.size * 0.19);
    ctx.strokeStyle = '#132438';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.lineWidth = Math.max(2, a.size * 0.105);
    ctx.strokeStyle = PLAYER_COLORS[route.owner];
    if (route.mode === 'ferry') ctx.setLineDash([a.size * 0.2, a.size * 0.14]);
    ctx.stroke();
    ctx.restore();
  }
  for (const site of state.sites) {
    const p = byId.get(site.tile)!;
    const radius = p.size * 0.35,
      player = PLAYER_COLORS[site.owner];
    ctx.fillStyle = '#17283d';
    ctx.strokeStyle = player;
    ctx.lineWidth = Math.max(2, p.size * 0.075);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = alpha(player, 0.6);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 1.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = player;
    ctx.font = `bold ${Math.max(11, radius * 1.25)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(site.level), p.x, p.y);
    if (site.dock) {
      ctx.fillStyle = player;
      ctx.beginPath();
      ctx.arc(p.x + radius * 0.92, p.y - radius * 0.92, p.size * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  clickCell(canvas, positions, (tile) => onSelect(tile.id));
}

export function drawAdvisorBoard(
  canvas: HTMLCanvasElement,
  model: TableModel,
  selected: string | null,
  onSelect: (id: string) => void,
): void {
  const { ctx, width, height } = canvasContext(canvas);
  background(ctx, width, height);
  const positions = hexLayout(model.cells, width, height);
  for (const p of positions) {
    const cell = p.cell,
      tint = cell.resource === null ? WATER : model.resources[cell.resource].color;
    hex(ctx, p.x, p.y, p.size - 2);
    ctx.fillStyle = alpha(tint, cell.blocked ? 0.14 : 0.35);
    ctx.fill();
    ctx.strokeStyle = selected === cell.id ? '#fff3d3' : alpha(tint, 0.7);
    ctx.lineWidth = selected === cell.id ? 3 : 1.3;
    ctx.stroke();
    icon(ctx, cell.resource, p.x, p.y - p.size * 0.02, p.size * 0.31, tint);
    ctx.font = `${Math.max(9, p.size * 0.21)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#edf4ff';
    const label =
      model.events.find((event) => event.id === cell.event)?.label ??
      (cell.event === 'always' ? 'Always' : 'None');
    ctx.fillText(label.slice(0, 10), p.x, p.y - p.size * 0.58);
    if (cell.units > 0) {
      ctx.fillStyle = '#1a2c40';
      ctx.strokeStyle = '#e3f4e9';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y + p.size * 0.45, p.size * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.max(10, p.size * 0.22)}px system-ui`;
      ctx.fillText(String(cell.units), p.x, p.y + p.size * 0.45);
    } else if (cell.owner && cell.owner !== 'Unclaimed') {
      ctx.fillStyle = '#e6d7ef';
      ctx.font = `${Math.max(8, p.size * 0.18)}px system-ui`;
      ctx.fillText(cell.owner.slice(0, 10), p.x, p.y + p.size * 0.46);
    }
    if (cell.blocked) {
      ctx.strokeStyle = '#ffb3b3';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(p.x - p.size * 0.46, p.y - p.size * 0.46);
      ctx.lineTo(p.x + p.size * 0.46, p.y + p.size * 0.46);
      ctx.stroke();
    }
  }
  if (!positions.length) {
    ctx.fillStyle = '#afc3df';
    ctx.textAlign = 'center';
    ctx.font = '15px system-ui';
    ctx.fillText('Add a region to build your table.', width / 2, height / 2);
  }
  clickCell(canvas, positions, (cell) => onSelect(cell.id));
}

export function selectedTileDescription(state: GameState, id: number): string {
  const tile = state.tiles[id],
    site = siteAt(state, id);
  const terrain =
    tile.resource === null ? 'Lagoon' : tile.surveyed ? REGIONS[tile.resource] : 'Concealed land';
  return `Region #${id + 1} · ${terrain}${tile.resource !== null && tile.surveyed ? ` · ${RESOURCE_NAMES[tile.resource]} yield ${tile.richness}` : ''}${site ? ` · ${state.players[site.owner].name}, level ${site.level}` : ''}`;
}
