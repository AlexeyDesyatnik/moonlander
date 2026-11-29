import { useEffect, useRef, useState } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  type CraftConfig,
  type FlightState,
} from '@moonlander/shared';
import {
  drawLanderSilhouette,
  prepareHiDpiCanvas,
  readCanvasTheme,
  type CanvasTheme,
} from '../utils/canvas.js';

interface LanderCanvasProps {
  readonly state: FlightState;
  readonly craft: CraftConfig;
  readonly ghostState?: FlightState | null;
  readonly primaryTag?: string;
  readonly ghostTag?: string;
}

const STARS: ReadonlyArray<readonly [number, number, number]> = [
  [0.08, 0.12, 1.2],
  [0.18, 0.24, 1.6],
  [0.27, 0.08, 1.1],
  [0.35, 0.19, 1.4],
  [0.44, 0.11, 1.0],
  [0.57, 0.15, 1.7],
  [0.66, 0.07, 1.2],
  [0.74, 0.22, 1.5],
  [0.85, 0.13, 1.3],
  [0.92, 0.27, 1.1],
  [0.14, 0.42, 1.0],
  [0.82, 0.38, 1.4],
  [0.61, 0.31, 1.1],
  [0.31, 0.36, 1.2],
];

function drawCrashBurst(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.lineWidth = 2;
  for (const angle of [-2.6, -2.0, -1.5, -1.1, -0.5]) {
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x + Math.cos(angle) * 34, y - 4 + Math.sin(angle) * 34);
    ctx.stroke();
  }
}

function drawGhostLander(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  centerX: number,
  feetY: number,
  ghostState: FlightState,
  craft: CraftConfig,
  tag: string,
) {
  const bodyBottomY = feetY - 14;
  const thrustRatio = craft.maxThrustN > 0 ? ghostState.actualThrustN / craft.maxThrustN : 0;

  drawLanderSilhouette(ctx, theme, {
    x: centerX,
    y: feetY,
    ghost: true,
    plumeLength: thrustRatio > 0.001 ? thrustRatio * 74 : 0,
  });

  ctx.save();
  ctx.strokeStyle = theme.accentTelemetry;
  if (ghostState.outcome.kind === 'hard_crash') {
    ctx.setLineDash([4, 3]);
    drawCrashBurst(ctx, centerX, feetY);
    ctx.setLineDash([]);
  }

  const tagX = centerX + 36;
  const tagY = bodyBottomY - 14;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(centerX + 18, tagY);
  ctx.lineTo(tagX - 4, tagY);
  ctx.stroke();

  ctx.fillStyle = theme.accentTelemetry;
  ctx.font = `700 11px ${theme.fontMono}`;
  ctx.textAlign = 'left';
  const ghostHeader =
    ghostState.outcome.kind === 'hard_crash' ? `${tag} (удар)` : tag;
  ctx.fillText(ghostHeader, tagX, tagY - 2);
  ctx.font = `10px ${theme.fontMono}`;
  ctx.fillStyle = theme.textPrimary;
  ctx.fillText(
    `h ${ghostState.altitudeM.toFixed(1)} м · v ${ghostState.descentSpeedMs.toFixed(1)} м/с`,
    tagX,
    tagY + 11,
  );

  ctx.restore();
}

export function LanderCanvas({
  state,
  craft,
  ghostState = null,
  primaryTag,
  ghostTag = 'Реально на Луне',
}: LanderCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [resizeTick, setResizeTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => setResizeTick((t) => t + 1));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const prepared = prepareHiDpiCanvas(canvas, 420, 360);
    if (!prepared) {
      return;
    }
    const { ctx, width, height } = prepared;

    const theme = readCanvasTheme();
    ctx.fillStyle = theme.bgVoid;
    ctx.fillRect(0, 0, width, height);

    // Stars
    ctx.fillStyle = theme.textMuted;
    for (const [sx, sy, radius] of STARS) {
      ctx.beginPath();
      ctx.arc(sx * width, sy * height, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    const groundY = height - 64;
    const topMargin = 32;
    const usableHeight = groundY - topMargin;
    const ceilingM = state.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER;
    const maxObservedAlt = Math.max(state.altitudeM, ghostState ? ghostState.altitudeM : 0);
    const viewMaxAltitudeM = Math.max(
      state.initialAltitudeM * 1.15,
      Math.min(ceilingM, maxObservedAlt * 1.1),
    );

    const altitudeToY = (altM: number): number => {
      const clamped = Math.max(0, Math.min(viewMaxAltitudeM, altM));
      return groundY - (clamped / viewMaxAltitudeM) * usableHeight;
    };

    // Altitude grid lines
    ctx.strokeStyle = theme.borderHairline;
    ctx.fillStyle = theme.textMuted;
    ctx.font = `11px ${theme.fontMono}`;
    ctx.textAlign = 'left';
    const gridSteps = 5;
    for (let i = 1; i <= gridSteps; i++) {
      const alt = (viewMaxAltitudeM / gridSteps) * i;
      const y = altitudeToY(alt);
      ctx.beginPath();
      ctx.moveTo(46, y);
      ctx.lineTo(width - 12, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(alt)} м`, 8, y + 4);
    }

    // Lunar surface
    ctx.fillStyle = theme.bgConsole;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width, groundY);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Surface top highlight
    ctx.strokeStyle = theme.borderStrong;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width, groundY);
    ctx.stroke();

    // Subtle craters
    ctx.fillStyle = theme.bgVoid;
    for (const [cx, cy, rx, ry] of [
      [width * 0.18, groundY + 26, 28, 8],
      [width * 0.78, groundY + 34, 34, 10],
      [width * 0.34, groundY + 46, 18, 6],
      [width * 0.65, groundY + 18, 16, 5],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Landing pad
    const centerX = width / 2;
    ctx.fillStyle = theme.textMuted;
    ctx.fillRect(centerX - 54, groundY - 4, 108, 6);
    const padOutcome = ghostState ? ghostState.outcome : state.outcome;
    ctx.fillStyle = padOutcome.kind === 'soft_landing' ? theme.statusOk : theme.accentAmber;
    ctx.fillRect(centerX - 50, groundY - 6, 8, 4);
    ctx.fillRect(centerX + 42, groundY - 6, 8, 4);

    // Optional ghost lander (true lunar position) rendered behind/alongside Earth's delayed view
    const feetY = altitudeToY(state.altitudeM);
    if (ghostState) {
      const ghostFeetY = altitudeToY(ghostState.altitudeM);
      drawGhostLander(ctx, theme, centerX, ghostFeetY, ghostState, craft, ghostTag);

      // Vertical gap indicator between Earth's delayed position and true lunar position
      const deltaH = ghostState.altitudeM - state.altitudeM;
      if (Math.abs(ghostFeetY - feetY) >= 8) {
        ctx.save();
        ctx.strokeStyle = theme.accentAmber;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(centerX - 42, feetY);
        ctx.lineTo(centerX - 42, ghostFeetY);
        ctx.stroke();

        const midY = (feetY + ghostFeetY) / 2;
        ctx.fillStyle = theme.accentAmber;
        ctx.font = `700 11px ${theme.fontMono}`;
        ctx.textAlign = 'right';
        ctx.fillText(`Δh ${deltaH >= 0 ? '+' : ''}${deltaH.toFixed(1)} м`, centerX - 48, midY + 3);
        ctx.restore();
      }
    }

    const bodyBottomY = feetY - 14;
    const thrustRatio = craft.maxThrustN > 0 ? state.actualThrustN / craft.maxThrustN : 0;
    const flicker = 0.92 + 0.16 * Math.abs(Math.sin(state.timeS * 47));
    const crashed = state.outcome.kind === 'hard_crash';
    drawLanderSilhouette(ctx, theme, {
      x: centerX,
      y: feetY,
      crashed,
      plumeLength: thrustRatio > 0.001 ? thrustRatio * 74 * flicker : 0,
    });

    // Primary lander callout tag when comparing against ghost
    if (ghostState && primaryTag) {
      const tagX = centerX - 36;
      const tagY = bodyBottomY - 14;
      ctx.strokeStyle = theme.accentAmber;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(centerX - 18, tagY);
      ctx.lineTo(tagX + 4, tagY);
      ctx.stroke();

      ctx.fillStyle = theme.accentAmber;
      ctx.font = `700 11px ${theme.fontMono}`;
      ctx.textAlign = 'right';
      ctx.fillText(primaryTag, tagX, tagY - 2);
      ctx.font = `10px ${theme.fontMono}`;
      ctx.fillStyle = theme.textPrimary;
      ctx.fillText(
        `h ${state.altitudeM.toFixed(1)} м · v ${state.descentSpeedMs.toFixed(1)} м/с`,
        tagX,
        tagY + 11,
      );
    }

    if (crashed) {
      ctx.strokeStyle = theme.statusDanger;
      drawCrashBurst(ctx, centerX, feetY);
    }

    // Ground label
    ctx.fillStyle = theme.textMuted;
    ctx.font = `11px ${theme.fontMono}`;
    ctx.textAlign = 'left';
    ctx.fillText('0 м — поверхность Луны', 8, groundY + 16);

    ctx.restore();
  }, [state, craft, ghostState, primaryTag, ghostTag, resizeTick]);

  return (
    <canvas
      ref={canvasRef}
      className="scene-canvas"
      role="img"
      aria-label="Анимация спуска посадочного модуля над поверхностью Луны"
    />
  );
}
