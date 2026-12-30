/** Small responsive canvas line chart for live learning measurements. */

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
}

interface ChartOptions {
  range?: [number, number];
  xValues?: readonly number[];
  formatY?: (value: number) => string;
  showLegend?: boolean;
}

export function drawProgressChart(
  canvas: HTMLCanvasElement,
  series: Series[],
  options: ChartOptions = {},
): void {
  const rect = canvas.getBoundingClientRect(),
    dpr = Math.min(devicePixelRatio || 1, 2),
    width = Math.max(300, rect.width),
    height = Math.max(140, rect.height);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#1c3049';
  ctx.fillRect(0, 0, width, height);
  const left = 42,
    right = width - 16,
    top = 18,
    bottom = height - 32,
    points = Math.max(2, ...series.map((row) => row.values.length));
  const [minimum, maximum] = options.range ?? [0, 1];
  const xStart = options.xValues?.[0] ?? 1;
  const xEnd = options.xValues?.at(-1) ?? points;
  ctx.font = '10px system-ui';
  ctx.textAlign = 'right';
  ctx.strokeStyle = '#4b668555';
  ctx.fillStyle = '#adc1dc';
  for (let tick = 0; tick <= 4; tick++) {
    const y = bottom - ((bottom - top) * tick) / 4;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    const value = minimum + ((maximum - minimum) * tick) / 4;
    ctx.fillText(options.formatY?.(value) ?? value.toFixed(2), left - 5, y + 3);
  }
  ctx.textAlign = 'center';
  for (const tick of [0, 0.5, 1]) {
    const x = left + (right - left) * tick;
    ctx.fillText(String(Math.round(xStart + (xEnd - xStart) * tick)), x, bottom + 16);
  }
  for (const row of series) {
    ctx.strokeStyle = row.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let started = false;
    row.values.forEach((value, index) => {
      if (value === null || !Number.isFinite(value)) return;
      const position = options.xValues
        ? (options.xValues[index] - xStart) / Math.max(1, xEnd - xStart)
        : index / (points - 1);
      const normalized = Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)));
      const x = left + (right - left) * position,
        y = bottom - (bottom - top) * normalized;
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  if (options.showLegend === false) return;
  ctx.textAlign = 'left';
  let x = left;
  for (const row of series) {
    ctx.fillStyle = row.color;
    ctx.fillRect(x, 6, 9, 3);
    ctx.fillStyle = '#dce9fb';
    ctx.fillText(row.name, x + 13, 10);
    x += ctx.measureText(row.name).width + 35;
  }
}
