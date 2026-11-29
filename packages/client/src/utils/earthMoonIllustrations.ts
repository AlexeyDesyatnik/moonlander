import type { CanvasTheme } from './canvas.js';

const DISC_SIZE = 64;

// Coastlines simplified for the relay display. Geographic reference:
// https://commons.wikimedia.org/wiki/File:Blank_globe.svg
const EARTH_LAND = `
  M 0 16 L 10 6 20 7 24 12 20 15 24 17 23 21 18 22 15 26
  15 30 13 30 11 26 7 28 10 33 15 35 15 37 11 36 6 32 1 27 Z
  M 14 36 L 19 33 23 34 26 38 31 40 30 44 26 47 24 52
  20 56 18 55 17 49 15 46 15 42 12 39 Z
  M 23 7 L 28 3 35 3 36 7 33 12 29 17 25 15 27 11 Z
  M 35 20 L 39 18 39 15 42 12 44 7 49 6 55 10 65 11 66 26
  60 27 54 32 51 27 46 24 43 26 38 24 34 25 34 22 Z
  M 38 26 L 45 26 49 29 53 31 51 36 47 39 46 45 42 51
  39 50 37 45 35 38 31 36 30 32 33 28 Z
  M 53 42 L 55 41 55 45 53 48 52 46 Z
  M 31 18 L 33 15 34 18 32 20 Z
  M 9 61 Q 23 56 34 60 Q 43 56 55 61 L 50 66 H 15 Z
`;

// Major maria on the near side, simplified from the geographical reference:
// https://commons.wikimedia.org/wiki/File:Moon-mare-near_side.svg
const MOON_MARIA = `
  M 13 21 C 11 17 18 13 22 16 C 24 13 29 12 33 16
  C 36 20 32 24 27 24 C 30 27 34 30 31 33
  C 28 37 23 34 22 40 C 16 42 11 37 13 32 C 9 30 10 25 13 21 Z
  M 34 20 C 37 16 43 16 44 21 C 45 24 42 26 45 28
  C 48 28 51 32 49 36 C 46 39 42 35 40 33
  C 37 33 35 30 37 27 C 33 26 32 23 34 20 Z
  M 48 20 C 50 17 55 18 56 22 C 56 25 52 27 49 25 C 47 24 47 22 48 20 Z
  M 25 37 C 29 34 35 38 34 42 C 31 45 25 44 24 41 Z
`;

let earthLand: Path2D | undefined;
let moonMaria: Path2D | undefined;

export function drawPlanetDisc(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  body: 'earth' | 'moon',
  centerX: number,
  centerY: number,
  diameter: number,
): void {
  ctx.save();
  ctx.translate(centerX - diameter / 2, centerY - diameter / 2);
  ctx.scale(diameter / DISC_SIZE, diameter / DISC_SIZE);
  ctx.beginPath();
  ctx.arc(32, 32, 31, 0, Math.PI * 2);
  ctx.clip();

  if (body === 'earth') {
    ctx.fillStyle = theme.accentTelemetry;
    ctx.globalAlpha = 0.44;
    ctx.fillRect(0, 0, DISC_SIZE, DISC_SIZE);
    ctx.fillStyle = theme.textSecondary;
    ctx.globalAlpha = 0.92;
    ctx.fill(earthLand ??= new Path2D(EARTH_LAND));
  } else {
    ctx.fillStyle = theme.textSecondary;
    ctx.fillRect(0, 0, DISC_SIZE, DISC_SIZE);
    ctx.fillStyle = theme.lunarSurface;
    ctx.globalAlpha = 0.62;
    ctx.fill(moonMaria ??= new Path2D(MOON_MARIA));

    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = theme.lunarSurface;
    ctx.lineWidth = 1.5;
    for (const [x, y, radiusX, radiusY] of [
      [30, 50, 3, 2.3],
      [20, 28, 2.5, 2.3],
      [45, 42, 3.5, 2.6],
      [31, 13, 2.7, 1.8],
      [13, 43, 3.2, 2.4],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(x, y, radiusX, radiusY, -0.4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // A flat limb shadow keeps the disc readable without a glossy gradient.
  ctx.fillStyle = theme.bgVoid;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(44, 3);
  ctx.bezierCurveTo(76, 34, 42, 66, 16, 58);
  ctx.lineTo(64, 66);
  ctx.lineTo(66, 4);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.65;
  ctx.strokeStyle = body === 'earth' ? theme.accentTelemetry : theme.textSecondary;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
