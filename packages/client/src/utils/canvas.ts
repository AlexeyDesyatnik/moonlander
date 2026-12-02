import { useEffect, useState, type RefObject } from 'react';

export function readCanvasTheme() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();

  return {
    bgVoid: token('--bg-void'),
    bgConsole: token('--bg-console'),
    bgSurface: token('--bg-surface'),
    bgSurfaceHover: token('--bg-surface-hover'),
    lunarSurface: token('--lunar-surface'),
    lunarRidge: token('--lunar-ridge'),
    lunarRidgeFacet: token('--lunar-ridge-facet'),
    lunarRegolithTop: token('--lunar-regolith-top'),
    lunarRegolithBase: token('--lunar-regolith-base'),
    lunarRegolithLight: token('--lunar-regolith-light'),
    lunarRegolithShadow: token('--lunar-regolith-shadow'),
    landerEnamelLight: token('--lander-enamel-light'),
    landerEnamel: token('--lander-enamel'),
    landerEnamelShadow: token('--lander-enamel-shadow'),
    borderHairline: token('--border-hairline'),
    borderStrong: token('--border-strong'),
    textPrimary: token('--text-primary'),
    textSecondary: token('--text-secondary'),
    textMuted: token('--text-muted'),
    accentAmber: token('--accent-amber'),
    accentTelemetry: token('--accent-telemetry'),
    statusOk: token('--status-ok'),
    statusDanger: token('--status-danger'),
    blocklyControlFill: token('--blockly-control-fill'),
    blocklyControlSecondary: token('--blockly-control-secondary'),
    blocklyTelemetryFill: token('--blockly-telemetry-fill'),
    blocklyTelemetrySecondary: token('--blockly-telemetry-secondary'),
    blocklyFormulaFill: token('--blockly-formula-fill'),
    blocklyFormulaSecondary: token('--blockly-formula-secondary'),
    blocklyLogicFill: token('--blockly-logic-fill'),
    blocklyLogicSecondary: token('--blockly-logic-secondary'),
    blocklyLogicBorder: token('--blockly-logic-border'),
    blocklyConstantFill: token('--blockly-constant-fill'),
    blocklyConstantSecondary: token('--blockly-constant-secondary'),
    blocklyConstantBorder: token('--blockly-constant-border'),
    blocklyMathFill: token('--blockly-math-fill'),
    blocklyMathSecondary: token('--blockly-math-secondary'),
    blocklyMathBorder: token('--blockly-math-border'),
    blocklyMemoryFill: token('--blockly-memory-fill'),
    blocklyMemorySecondary: token('--blockly-memory-secondary'),
    blocklyMemoryBorder: token('--blockly-memory-border'),
    fontMono: token('--font-mono'),
    fontSans: token('--font-sans'),
  };
}

export type CanvasTheme = ReturnType<typeof readCanvasTheme>;

let canvasFontsLoaded: Promise<unknown> | undefined;

export function useCanvasLayout(canvasRef: RefObject<HTMLCanvasElement | null>): number {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    let disposed = false;
    const redraw = () => {
      if (!disposed) {
        setRevision((value) => value + 1);
      }
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(redraw);
    observer?.observe(canvas);

    // Canvas text needs an explicit redraw after web fonts load, including when paused.
    if (document.fonts) {
      if (!canvasFontsLoaded) {
        const { fontMono, fontSans } = readCanvasTheme();
        canvasFontsLoaded = Promise.allSettled([
          document.fonts.load(`11px ${fontMono}`),
          document.fonts.load(`600 11px ${fontMono}`),
          document.fonts.load(`700 11px ${fontMono}`),
          document.fonts.load(`600 11px ${fontSans}`),
          document.fonts.load(`700 11px ${fontSans}`),
        ]);
      }
      void canvasFontsLoaded.then(redraw);
    }

    return () => {
      disposed = true;
      observer?.disconnect();
    };
  }, [canvasRef]);

  return revision;
}

interface LanderPose {
  readonly x: number;
  readonly y: number;
  readonly angle?: number;
  readonly scale?: number;
  readonly alpha?: number;
  readonly plumeLength?: number;
  readonly exhaustPhase?: number;
  readonly ghost?: boolean;
  readonly crashed?: boolean;
}

// The drawing is anchored at the landing pads, with the antenna at the top.
export const LANDER_HEIGHT_PX = 60;

type LanderPoint = readonly [number, number];

export function drawLanderSilhouette(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  {
    x,
    y,
    angle = 0,
    scale = 1,
    alpha = 1,
    plumeLength = 0,
    exhaustPhase = 0,
    ghost = false,
    crashed = false,
  }: LanderPose,
): void {
  if (alpha <= 0.005) {
    return;
  }

  ctx.save();
  const opacity = ctx.globalAlpha * alpha;
  ctx.globalAlpha = opacity;
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  if (crashed) {
    // Let the body sag toward the buckled strut while keeping the pads at ground level.
    ctx.translate(0, 3.6);
    ctx.rotate(0.14);
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const nozzleTopY = -14;
  const nozzleExitY = nozzleTopY + 6;

  if (!crashed && plumeLength > 0) {
    const drawCurvedPlume = (halfWidth: number, bulge: number, length: number) => {
      ctx.beginPath();
      ctx.moveTo(-halfWidth, nozzleExitY);
      ctx.quadraticCurveTo(-halfWidth * bulge, nozzleExitY + length * 0.34, 0, nozzleExitY + length);
      ctx.quadraticCurveTo(halfWidth * bulge, nozzleExitY + length * 0.34, halfWidth, nozzleExitY);
      ctx.closePath();
      ctx.fill();
    };

    if (!ghost) {
      // Soft ambient engine bloom beneath the nozzle
      ctx.save();
      ctx.translate(0, nozzleExitY + plumeLength * 0.35);
      ctx.scale(13 + plumeLength * 0.24, 11 + plumeLength * 0.56);
      const bloom = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      bloom.addColorStop(0, theme.accentAmber);
      bloom.addColorStop(1, 'transparent');
      ctx.globalAlpha = opacity * 0.34;
      ctx.fillStyle = bloom;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }

    ctx.fillStyle = ghost ? theme.accentTelemetry : theme.accentAmber;
    ctx.globalAlpha = opacity * (ghost ? 0.38 : 0.88);
    drawCurvedPlume(5.2, 1.32, plumeLength);

    if (!ghost) {
      ctx.fillStyle = theme.landerEnamelLight;
      ctx.globalAlpha = opacity * 0.92;
      drawCurvedPlume(3.1, 1.15, plumeLength * 0.58);

      ctx.fillStyle = theme.textPrimary;
      ctx.globalAlpha = opacity;
      drawCurvedPlume(1.7, 1.05, plumeLength * 0.3);

      // Lightweight deterministic exhaust particles streaming from the plume
      if (plumeLength > 8) {
        const sparkCount = Math.min(8, Math.max(3, Math.round(plumeLength / 9)));
        for (let i = 0; i < sparkCount; i++) {
          const p = (exhaustPhase * 2.4 + i / sparkCount) % 1;
          const spread = Math.sin(i * 11.7 + exhaustPhase * 6) * (1.8 + p * 4.5);
          const py = nozzleExitY + plumeLength * (0.28 + p * 0.92);
          const pr = Math.max(0.6, (1 - p) * 1.5);
          ctx.globalAlpha = opacity * (1 - p) * 0.72;
          ctx.fillStyle = p < 0.35 ? theme.textPrimary : theme.accentAmber;
          ctx.beginPath();
          ctx.arc(spread, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = opacity;
  }

  ctx.setLineDash(ghost ? [3, 2] : []);

  const paintShape = (fill: string) => {
    ctx.fillStyle = ghost ? theme.accentTelemetry : fill;
    ctx.globalAlpha = ghost ? opacity * 0.16 : opacity;
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = ghost ? theme.accentTelemetry : theme.borderStrong;
    ctx.lineWidth = ghost ? 1.2 : 0.8;
    ctx.stroke();
  };

  const polygon = (fill: string, first: LanderPoint, ...points: LanderPoint[]) => {
    ctx.beginPath();
    ctx.moveTo(...first);
    for (const point of points) ctx.lineTo(...point);
    ctx.closePath();
    paintShape(fill);
  };

  const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    paintShape(fill);
  };

  const line = (from: LanderPoint, to: LanderPoint, color: string, width: number) => {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...to);
    ctx.strokeStyle = ghost ? theme.accentTelemetry : color;
    ctx.lineWidth = width;
    ctx.stroke();
  };

  const leg = (mount: LanderPoint, pad: LanderPoint, brace: LanderPoint, metal: string, bend?: LanderPoint) => {
    const [padX, padY] = pad;
    const joint: LanderPoint = bend ?? [0.4 * mount[0] + 0.6 * padX, 0.4 * mount[1] + 0.6 * padY];
    if (!ghost) line(brace, joint, theme.textMuted, 1.3);
    if (bend) line(mount, bend, metal, 1.8);
    line(bend ?? mount, [padX, padY - 1], metal, 1.8);
    ellipse(padX, padY, 4.1, 1.4, metal);
  };

  const tank = (cx: number, cy: number, radius: number) => {
    ellipse(cx, cy, radius, radius, theme.landerEnamel);
    if (!ghost) {
      ctx.beginPath();
      ctx.ellipse(
        cx - radius * 0.14,
        cy - radius * 0.2,
        radius * 0.69,
        radius * 0.65,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = theme.landerEnamelLight;
      ctx.fill();
    }
  };

  leg([-10, -20], [-17, -8], [-4, -17], theme.textMuted);
  leg([10, -20], [19, -8], [3, -17], theme.textMuted);

  // Seen from above, the nozzle shows its bell wall rather than its opening.
  ctx.beginPath();
  ctx.moveTo(-2.5, nozzleTopY);
  ctx.lineTo(2.5, nozzleTopY);
  ctx.bezierCurveTo(2.5, -12, 3.2, -10, 5, nozzleExitY);
  ctx.quadraticCurveTo(0, nozzleExitY + 0.6, -5, nozzleExitY);
  ctx.bezierCurveTo(-3.2, -10, -2.5, -12, -2.5, nozzleTopY);
  ctx.closePath();
  paintShape(theme.textMuted);
  if (!ghost) line([-1.4, nozzleTopY + 0.6], [-3.2, nozzleExitY - 0.7], theme.textSecondary, 0.65);

  // Landing stage, with the front struts and tanks covering the far side.
  const platformColor = crashed ? theme.statusDanger : theme.landerEnamelShadow;
  polygon(platformColor, [-20, -25], [16, -25], [22, -19], [14, -14], [-13, -14], [-21, -18]);
  polygon(theme.landerEnamel, [-20, -25], [-10, -29], [13, -29], [21, -23], [14, -20], [-15, -20]);
  leg([-15, -20], [-26, -1.8], [-8, -15], theme.textPrimary);
  leg([15, -20], crashed ? [25, -9.2] : [26, -1.8], [8, -15], theme.textPrimary, crashed ? [29, -12] : undefined);
  tank(-13, -24.5, 8.1);
  tank(14, -24, 8.5);

  // Ascent stage and sample-return capsule.
  polygon(theme.textSecondary, [-6.5, -39], [5.5, -39], [8.5, -21], [-8.5, -21]);
  if (!ghost) {
    ctx.beginPath();
    ctx.moveTo(-4.8, -39);
    ctx.lineTo(-0.5, -39);
    ctx.lineTo(-0.5, -23);
    ctx.lineTo(-6, -23);
    ctx.closePath();
    ctx.fillStyle = theme.textPrimary;
    ctx.fill();
    line([-7, -28], [7, -28], theme.borderStrong, 0.85);
    line([16, -24], [20, -18], theme.textPrimary, 1.1);
    line([20, -18], [20, -9], theme.textSecondary, 1.1);
  }
  tank(-6.5, -42, 4.4);
  tank(7, -42, 4.6);
  polygon(theme.textPrimary, [-3.3, -49], [3.3, -49], [3.3, -41.5], [-3.3, -41.5]);
  tank(0, -52, 5.9);
  line([-4.5, -53], [9.6, -59], theme.textPrimary, 0.8);

  ctx.restore();
}

export interface PreparedCanvas {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
}

export function prepareHiDpiCanvas(
  canvas: HTMLCanvasElement,
  fallbackWidth: number,
  fallbackHeight: number,
): PreparedCanvas | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || fallbackWidth;
  const height = canvas.clientHeight || fallbackHeight;
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  return { ctx, width, height };
}
