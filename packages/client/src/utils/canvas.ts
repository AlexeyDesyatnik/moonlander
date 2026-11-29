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
    borderHairline: token('--border-hairline'),
    borderStrong: token('--border-strong'),
    textPrimary: token('--text-primary'),
    textSecondary: token('--text-secondary'),
    textMuted: token('--text-muted'),
    accentAmber: token('--accent-amber'),
    accentTelemetry: token('--accent-telemetry'),
    statusOk: token('--status-ok'),
    statusDanger: token('--status-danger'),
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
  readonly ghost?: boolean;
  readonly crashed?: boolean;
}

export function drawLanderSilhouette(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  { x, y, angle = 0, scale = 1, alpha = 1, plumeLength = 0, ghost = false, crashed = false }: LanderPose,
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

  const bodyBottomY = -14;
  const outline = ghost ? theme.accentTelemetry : theme.textPrimary;

  if (plumeLength > 0) {
    const nozzleY = bodyBottomY + 5;
    const drawPlume = (halfWidth: number, length: number) => {
      ctx.beginPath();
      ctx.moveTo(-halfWidth, nozzleY);
      ctx.lineTo(halfWidth, nozzleY);
      ctx.lineTo(0, nozzleY + length);
      ctx.closePath();
      ctx.fill();
    };
    ctx.fillStyle = ghost ? theme.accentTelemetry : theme.accentAmber;
    ctx.globalAlpha = opacity * (ghost ? 0.4 : 0.8);
    drawPlume(7, plumeLength);
    if (!ghost) {
      ctx.fillStyle = theme.textPrimary;
      ctx.globalAlpha = opacity;
      drawPlume(3.5, plumeLength * 0.45);
    }
    ctx.globalAlpha = opacity;
  }

  if (ghost) {
    ctx.setLineDash([4, 3]);
  }

  ctx.strokeStyle = ghost ? outline : theme.textSecondary;
  ctx.lineWidth = ghost ? 1.8 : 2.5;
  ctx.beginPath();
  ctx.moveTo(-13, bodyBottomY - 2);
  ctx.lineTo(-24, 0);
  ctx.moveTo(13, bodyBottomY - 2);
  ctx.lineTo(24, 0);
  ctx.stroke();

  ctx.strokeStyle = outline;
  ctx.lineWidth = ghost ? 1.8 : 3;
  ctx.beginPath();
  ctx.moveTo(-29, 0);
  ctx.lineTo(-19, 0);
  ctx.moveTo(19, 0);
  ctx.lineTo(29, 0);
  ctx.stroke();

  ctx.fillStyle = ghost ? theme.accentTelemetry : theme.textMuted;
  if (ghost) {
    ctx.globalAlpha = opacity * 0.4;
  }
  ctx.beginPath();
  ctx.moveTo(-6, bodyBottomY);
  ctx.lineTo(6, bodyBottomY);
  ctx.lineTo(9, bodyBottomY + 6);
  ctx.lineTo(-9, bodyBottomY + 6);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = opacity;

  const fillAndStroke = () => {
    if (ghost) {
      ctx.globalAlpha = opacity * 0.16;
    }
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.stroke();
  };

  ctx.fillStyle = ghost ? theme.accentTelemetry : crashed ? theme.statusDanger : theme.accentAmber;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-16, bodyBottomY - 14, 32, 14, 3);
  fillAndStroke();

  ctx.fillStyle = outline;
  ctx.strokeStyle = ghost ? outline : theme.textMuted;
  ctx.beginPath();
  ctx.moveTo(-13, bodyBottomY - 14);
  ctx.lineTo(-9, bodyBottomY - 30);
  ctx.lineTo(9, bodyBottomY - 30);
  ctx.lineTo(13, bodyBottomY - 14);
  ctx.closePath();
  fillAndStroke();

  if (!ghost) {
    ctx.fillStyle = theme.accentTelemetry;
    ctx.beginPath();
    ctx.roundRect(-6, bodyBottomY - 25, 12, 6, 2);
    ctx.fill();
  }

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
