/** Small responsive canvas line chart for live learning measurements. */

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
}
export function drawProgressChart(canvas: HTMLCanvasElement, series: Series[]): void {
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
    ctx.fillText((tick / 4).toFixed(2), left - 5, y + 3);
  }
  ctx.textAlign = 'center';
  for (const tick of [0, 0.5, 1]) {
    const x = left + (right - left) * tick;
    ctx.fillText(String(Math.max(1, Math.round(points * tick))), x, bottom + 16);
  }
  for (const row of series) {
    ctx.strokeStyle = row.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let started = false;
    row.values.forEach((value, index) => {
      if (value === null || !Number.isFinite(value)) return;
      const x = left + ((right - left) * index) / (points - 1),
        y = bottom - (bottom - top) * Math.max(0, Math.min(1, value));
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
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
