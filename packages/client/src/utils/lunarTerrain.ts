import type { CanvasTheme } from './canvas.js';

type Point = readonly [number, number];

const RIDGE_PROFILE: readonly Point[] = [
  [0, 0.35], [0.06, 0.48], [0.11, 0.75], [0.15, 0.81], [0.20, 0.58], [0.24, 0.52],
  [0.29, 0.72], [0.34, 0.41], [0.40, 0.34], [0.48, 0.42], [0.53, 0.58], [0.58, 0.77],
  [0.62, 0.68], [0.65, 1], [0.68, 1.06], [0.72, 0.87], [0.77, 0.39], [0.81, 0.47],
  [0.86, 0.65], [0.90, 0.62], [0.95, 0.53], [1, 0.41],
];

const RIDGE_FACETS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.08, 0.15, 0.81, 0.24],
  [0.50, 0.58, 0.77, 0.64],
  [0.61, 0.68, 1.06, 0.77],
  [0.80, 0.86, 0.65, 0.94],
];

const ROCKS: ReadonlyArray<readonly [number, number, number]> = [
  [0.03, 0.76, 4], [0.12, 0.85, 5], [0.34, 0.70, 4.6],
  [0.62, 0.56, 3.6], [0.86, 0.57, 6.5], [0.94, 0.85, 4.8],
];

interface TerrainLayer {
  readonly key: string;
  readonly canvas: HTMLCanvasElement;
}

const terrainLayers = new WeakMap<HTMLCanvasElement, TerrainLayer>();

function fillPolygon(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  const [first, ...rest] = points;
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(...first);
  for (const point of rest) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fill();
}

function paintTerrain(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  width: number,
  groundY: number,
  groundDepth: number,
  contactX: number,
  ridgeHeight: number,
): void {
  const bottom = groundY + groundDepth;
  const ridgeShade = ctx.createLinearGradient(0, groundY - ridgeHeight, 0, groundY);
  ridgeShade.addColorStop(0, theme.lunarRidge);
  ridgeShade.addColorStop(1, theme.lunarRidgeFacet);
  ctx.fillStyle = ridgeShade;
  fillPolygon(ctx, [
    ...RIDGE_PROFILE.map(([x, y]): Point => [x * width, groundY - y * ridgeHeight]),
    [width, groundY + 3], [0, groundY + 3],
  ]);
  ctx.fillStyle = theme.lunarRidgeFacet;
  for (const [left, peak, elevation, right] of RIDGE_FACETS) {
    fillPolygon(ctx, [
      [left * width, groundY], [peak * width, groundY - elevation * ridgeHeight + 0.6],
      [(peak + 0.012) * width, groundY - ridgeHeight * 0.32], [right * width, groundY],
    ]);
  }

  ctx.save();
  ctx.beginPath();
  const edgeSteps = Math.ceil(width / 12);
  ctx.moveTo(0, groundY);
  for (let i = 1; i <= edgeSteps; i++) {
    const x = width * i / edgeSteps;
    // Keep the touchdown or launch point level under the module.
    const relief = Math.min(1, Math.max(0, (Math.abs(x - contactX) - 44) / 37));
    const undulation = Math.sin(i * 1.21) + Math.cos(i * 0.49) * 1.1;
    ctx.lineTo(x, groundY + undulation * relief * 0.8);
  }
  ctx.lineTo(width, bottom);
  ctx.lineTo(0, bottom);
  ctx.closePath();
  ctx.clip();

  const soilShade = ctx.createLinearGradient(0, groundY, 0, bottom);
  soilShade.addColorStop(0, theme.lunarRegolithTop);
  soilShade.addColorStop(1, theme.lunarRegolithBase);
  ctx.fillStyle = soilShade;
  ctx.fillRect(0, groundY - 2, width, groundDepth + 2);

  // A fixed seed keeps the texture from shifting between redraws.
  let seed = 3218;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 32; i++) {
    const x = random() * width;
    const y = groundY + random() * groundDepth;
    const radiusX = 12 + random() * 61;
    const radiusY = 2 + random() * 7;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(radiusX, radiusY);
    const patch = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    patch.addColorStop(0, i % 2 === 0 ? theme.lunarRegolithLight : theme.lunarRegolithShadow);
    patch.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = patch;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  for (let i = 0; i < width * 0.85; i++) {
    const x = random() * width;
    const depth = random();
    const size = 0.45 + depth * random() * 1.65;
    ctx.globalAlpha = 0.05 + random() * 0.14;
    ctx.fillStyle = i % 3 === 0 ? theme.lunarRegolithShadow : theme.lunarRegolithLight;
    ctx.fillRect(x, groundY + depth * groundDepth, size * 1.6, size * 0.65);
  }
  ctx.globalAlpha = 1;

  for (const [offset, depth, size] of ROCKS) {
    const x = offset * width;
    if (Math.abs(x - contactX) <= 42) continue;
    ctx.save();
    ctx.translate(x, groundY + depth * groundDepth);
    ctx.scale(size, size);
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = theme.lunarRegolithShadow;
    fillPolygon(ctx, [[-0.55, 0.07], [0.38, -0.12], [1.32, 0.12], [0.92, 0.35], [-0.36, 0.24]]);
    ctx.fillStyle = theme.lunarRegolithLight;
    fillPolygon(ctx, [[-0.61, 0.08], [-0.32, -0.30], [0.02, -0.51], [0.47, -0.25], [0.64, 0.10], [0.13, 0.22]]);
    ctx.fillStyle = theme.lunarRegolithShadow;
    fillPolygon(ctx, [[-0.08, -0.16], [0.47, -0.25], [0.64, 0.10], [0.13, 0.22], [-0.61, 0.08]]);
    ctx.restore();
  }
  ctx.restore();
}

export function drawLunarTerrain(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  width: number,
  height: number,
  groundY: number,
  contactX: number,
  ridgeHeight: number,
): void {
  const groundDepth = height - groundY;
  const layerGroundY = ridgeHeight + 3;
  const layerHeight = layerGroundY + groundDepth;
  const scale = ctx.getTransform().a;
  const key = [
    width, groundDepth, contactX, ridgeHeight, scale,
    theme.lunarRidge, theme.lunarRidgeFacet, theme.lunarRegolithTop,
    theme.lunarRegolithBase, theme.lunarRegolithLight, theme.lunarRegolithShadow,
  ].join(',');
  let layer = terrainLayers.get(ctx.canvas);
  if (layer?.key !== key) {
    // Rebuild only the strip of static terrain when its geometry or palette changes.
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(layerHeight * scale));
    const layerContext = canvas.getContext('2d');
    if (!layerContext) return;
    layerContext.scale(canvas.width / width, canvas.height / layerHeight);
    paintTerrain(layerContext, theme, width, layerGroundY, groundDepth, contactX, ridgeHeight);
    layer = { key, canvas };
    terrainLayers.set(ctx.canvas, layer);
  }
  ctx.drawImage(layer.canvas, 0, groundY - layerGroundY, width, layerHeight);
}
