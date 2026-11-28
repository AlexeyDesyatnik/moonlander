import { useEffect, useRef, useState } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  type CraftConfig,
  type FlightState,
} from '@moonlander/shared';
import { prepareHiDpiCanvas } from '../utils/canvas.js';

interface LanderCanvasProps {
  readonly state: FlightState;
  readonly craft: CraftConfig;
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

export function LanderCanvas({ state, craft }: LanderCanvasProps) {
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

    // Space backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#040814');
    sky.addColorStop(0.75, '#0b1428');
    sky.addColorStop(1, '#121d33');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Stars
    for (const [sx, sy, radius] of STARS) {
      ctx.fillStyle = 'rgba(226, 238, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(sx * width, sy * height, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    const groundY = height - 64;
    const topMargin = 32;
    const usableHeight = groundY - topMargin;
    const ceilingM = state.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER;
    const viewMaxAltitudeM = Math.max(state.initialAltitudeM * 1.15, Math.min(ceilingM, state.altitudeM * 1.1));

    const altitudeToY = (altM: number): number => {
      const clamped = Math.max(0, Math.min(viewMaxAltitudeM, altM));
      return groundY - (clamped / viewMaxAltitudeM) * usableHeight;
    };

    // Altitude grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.font = '11px ui-monospace, Consolas, monospace';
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
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width, groundY);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Surface top highlight
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width, groundY);
    ctx.stroke();

    // Subtle craters
    ctx.fillStyle = '#1e293b';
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
    ctx.fillStyle = '#475569';
    ctx.fillRect(centerX - 54, groundY - 4, 108, 6);
    ctx.fillStyle = state.outcome.kind === 'soft_landing' ? '#22c55e' : '#f59e0b';
    ctx.fillRect(centerX - 50, groundY - 6, 8, 4);
    ctx.fillRect(centerX + 42, groundY - 6, 8, 4);

    // Lander coordinates (feet sit on groundY when altitudeM === 0)
    const feetY = altitudeToY(state.altitudeM);
    const bodyBottomY = feetY - 14;
    const thrustRatio = craft.maxThrustN > 0 ? state.actualThrustN / craft.maxThrustN : 0;

    // Engine exhaust plume (strictly proportional to actual thrust)
    if (thrustRatio > 0.001) {
      const flicker = 0.92 + 0.16 * Math.abs(Math.sin(state.timeS * 47));
      const maxPlumeLength = 74;
      const plumeLength = thrustRatio * maxPlumeLength * flicker;
      const nozzleY = bodyBottomY + 5;

      const outerGrad = ctx.createLinearGradient(centerX, nozzleY, centerX, nozzleY + plumeLength);
      outerGrad.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
      outerGrad.addColorStop(0.35, 'rgba(249, 115, 22, 0.85)');
      outerGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');

      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.moveTo(centerX - 7, nozzleY);
      ctx.lineTo(centerX + 7, nozzleY);
      ctx.lineTo(centerX, nozzleY + plumeLength);
      ctx.closePath();
      ctx.fill();

      // Inner bright core
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.moveTo(centerX - 3.5, nozzleY);
      ctx.lineTo(centerX + 3.5, nozzleY);
      ctx.lineTo(centerX, nozzleY + plumeLength * 0.45);
      ctx.closePath();
      ctx.fill();
    }

    // Lander legs
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(centerX - 13, bodyBottomY - 2);
    ctx.lineTo(centerX - 24, feetY);
    ctx.moveTo(centerX + 13, bodyBottomY - 2);
    ctx.lineTo(centerX + 24, feetY);
    ctx.stroke();

    // Foot pads
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(centerX - 29, feetY);
    ctx.lineTo(centerX - 19, feetY);
    ctx.moveTo(centerX + 19, feetY);
    ctx.lineTo(centerX + 29, feetY);
    ctx.stroke();

    // Engine nozzle
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(centerX - 6, bodyBottomY);
    ctx.lineTo(centerX + 6, bodyBottomY);
    ctx.lineTo(centerX + 9, bodyBottomY + 6);
    ctx.lineTo(centerX - 9, bodyBottomY + 6);
    ctx.closePath();
    ctx.fill();

    // Descent stage (gold foil)
    ctx.fillStyle = state.outcome.kind === 'hard_crash' ? '#dc2626' : '#d97706';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(centerX - 16, bodyBottomY - 14, 32, 14, 3);
    ctx.fill();
    ctx.stroke();

    // Ascent cabin
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(centerX - 13, bodyBottomY - 14);
    ctx.lineTo(centerX - 9, bodyBottomY - 30);
    ctx.lineTo(centerX + 9, bodyBottomY - 30);
    ctx.lineTo(centerX + 13, bodyBottomY - 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cabin viewport
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.roundRect(centerX - 6, bodyBottomY - 25, 12, 6, 2);
    ctx.fill();

    // Crash burst visual
    if (state.outcome.kind === 'hard_crash') {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 2;
      for (const angle of [-2.6, -2.0, -1.5, -1.1, -0.5]) {
        ctx.beginPath();
        ctx.moveTo(centerX, feetY - 4);
        ctx.lineTo(centerX + Math.cos(angle) * 34, feetY - 4 + Math.sin(angle) * 34);
        ctx.stroke();
      }
    }

    // Ground label
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('0 м — Поверхность Луны', 8, groundY + 16);

    ctx.restore();
  }, [state, craft, resizeTick]);

  return (
    <canvas
      ref={canvasRef}
      className="scene-canvas"
      aria-label="Анимация спуска Посадочного модуля над поверхностью Луны"
    />
  );
}
