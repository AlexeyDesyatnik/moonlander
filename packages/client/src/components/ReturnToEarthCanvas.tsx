import { useEffect, useRef, useState } from 'react';
import { EARTH_MOON_DISTANCE_KM } from '@moonlander/shared';
import { prepareHiDpiCanvas } from '../utils/canvas.js';

const ANIMATION_DURATION_S = 5.5;
const IGNITION_START_S = 0.7;

const RETURN_STARS: ReadonlyArray<readonly [number, number, number]> = [
  [0.06, 0.14, 1.2],
  [0.14, 0.28, 1.5],
  [0.21, 0.09, 1.1],
  [0.32, 0.22, 1.4],
  [0.41, 0.12, 1.0],
  [0.52, 0.18, 1.6],
  [0.61, 0.09, 1.2],
  [0.68, 0.34, 1.4],
  [0.76, 0.48, 1.1],
  [0.88, 0.42, 1.3],
  [0.11, 0.47, 1.1],
  [0.45, 0.41, 1.3],
  [0.27, 0.56, 1.0],
  [0.93, 0.28, 1.2],
];

function drawLanderSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angleRad: number,
  scale: number,
  thrustFactor: number,
  elapsedS: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(scale, scale);

  const bodyBottomY = -14;

  // Engine exhaust plume
  if (thrustFactor > 0.02) {
    const flicker = 0.9 + 0.2 * Math.abs(Math.sin(elapsedS * 44));
    const plumeLength = thrustFactor * 72 * flicker;
    const nozzleY = bodyBottomY + 5;

    const grad = ctx.createLinearGradient(0, nozzleY, 0, nozzleY + plumeLength);
    grad.addColorStop(0, 'rgba(255, 248, 210, 0.98)');
    grad.addColorStop(0.35, 'rgba(249, 115, 22, 0.88)');
    grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-7, nozzleY);
    ctx.lineTo(7, nozzleY);
    ctx.lineTo(0, nozzleY + plumeLength);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.beginPath();
    ctx.moveTo(-3.5, nozzleY);
    ctx.lineTo(3.5, nozzleY);
    ctx.lineTo(0, nozzleY + plumeLength * 0.45);
    ctx.closePath();
    ctx.fill();
  }

  // Legs & pads
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-13, bodyBottomY - 2);
  ctx.lineTo(-24, 0);
  ctx.moveTo(13, bodyBottomY - 2);
  ctx.lineTo(24, 0);
  ctx.stroke();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-29, 0);
  ctx.lineTo(-19, 0);
  ctx.moveTo(19, 0);
  ctx.lineTo(29, 0);
  ctx.stroke();

  // Nozzle
  ctx.fillStyle = '#64748b';
  ctx.beginPath();
  ctx.moveTo(-6, bodyBottomY);
  ctx.lineTo(6, bodyBottomY);
  ctx.lineTo(9, bodyBottomY + 6);
  ctx.lineTo(-9, bodyBottomY + 6);
  ctx.closePath();
  ctx.fill();

  // Descent stage
  ctx.fillStyle = '#d97706';
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-16, bodyBottomY - 14, 32, 14, 3);
  ctx.fill();
  ctx.stroke();

  // Ascent cabin
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-13, bodyBottomY - 14);
  ctx.lineTo(-9, bodyBottomY - 30);
  ctx.lineTo(9, bodyBottomY - 30);
  ctx.lineTo(13, bodyBottomY - 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cabin viewport
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.roundRect(-6, bodyBottomY - 25, 12, 6, 2);
  ctx.fill();

  ctx.restore();
}

export function ReturnToEarthCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [replaySeed, setReplaySeed] = useState(0);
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
    let rafId = 0;
    let startTimestampMs: number | null = null;

    const renderFrame = (timestampMs: number) => {
      if (startTimestampMs === null) {
        startTimestampMs = timestampMs;
      }
      const elapsedS = Math.min(ANIMATION_DURATION_S, Math.max(0, (timestampMs - startTimestampMs) / 1000));
      const prepared = prepareHiDpiCanvas(canvas, 640, 230);
      if (!prepared) {
        return;
      }
      const { ctx, width, height } = prepared;

      // Deep space gradient
      const sky = ctx.createLinearGradient(0, 0, width, height);
      sky.addColorStop(0, '#040814');
      sky.addColorStop(0.65, '#0b142a');
      sky.addColorStop(1, '#121f3b');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Stars
      for (const [sx, sy, r] of RETURN_STARS) {
        ctx.fillStyle = 'rgba(226, 238, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(sx * width, sy * height, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Earth in upper-right sky
      const earthX = width * 0.82;
      const earthY = height * 0.25;
      const earthR = Math.min(34, Math.max(22, height * 0.13));

      const halo = ctx.createRadialGradient(earthX, earthY, earthR * 0.75, earthX, earthY, earthR * 2.1);
      halo.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
      halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR * 2.1, 0, Math.PI * 2);
      ctx.fill();

      const globe = ctx.createRadialGradient(
        earthX - earthR * 0.3,
        earthY - earthR * 0.3,
        earthR * 0.15,
        earthX,
        earthY,
        earthR,
      );
      globe.addColorStop(0, '#7dd3fc');
      globe.addColorStop(0.45, '#0284c7');
      globe.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = globe;
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR, 0, Math.PI * 2);
      ctx.fill();

      // Continents & cloud wisps
      ctx.fillStyle = 'rgba(52, 211, 153, 0.65)';
      ctx.beginPath();
      ctx.ellipse(earthX - earthR * 0.25, earthY - earthR * 0.1, earthR * 0.32, earthR * 0.2, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(earthX + earthR * 0.24, earthY + earthR * 0.18, earthR * 0.24, earthR * 0.16, 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#bae6fd';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Земля · ${EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км`, earthX, earthY + earthR + 15);

      // Lunar surface & launch pad at lower left
      const groundY = height - 40;
      const padX = width * 0.2;
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, groundY, width, height - groundY);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      ctx.lineTo(width, groundY);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.fillRect(padX - 46, groundY - 4, 92, 6);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(padX - 42, groundY - 6, 8, 4);
      ctx.fillRect(padX + 34, groundY - 6, 8, 4);

      // Trajectory arc from pad toward Earth
      const flightProgress = Math.max(
        0,
        Math.min(1, (elapsedS - IGNITION_START_S) / (ANIMATION_DURATION_S - IGNITION_START_S)),
      );
      const eased = flightProgress * flightProgress * (3 - 2 * flightProgress);
      const ctrlX = padX + (earthX - padX) * 0.28;
      const ctrlY = groundY - (groundY - earthY) * 0.85;

      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padX, groundY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, earthX, earthY);
      ctx.stroke();
      ctx.restore();

      // Evaluate position & tangent along quadratic Bezier
      const u = 1 - eased;
      const craftX = u * u * padX + 2 * u * eased * ctrlX + eased * eased * earthX;
      const craftY = u * u * groundY + 2 * u * eased * ctrlY + eased * eased * earthY;
      const dx = 2 * u * (ctrlX - padX) + 2 * eased * (earthX - ctrlX);
      const dy = 2 * u * (ctrlY - groundY) + 2 * eased * (earthY - ctrlY);
      const headingAngle = flightProgress > 0.02 ? Math.atan2(dy, dx) + Math.PI / 2 : 0;
      const scale = 1 - 0.62 * eased;

      // Pad ignition glow
      if (elapsedS >= IGNITION_START_S - 0.15 && flightProgress < 0.4) {
        const glowAlpha = Math.max(0, 0.65 * (1 - flightProgress / 0.4));
        const glow = ctx.createRadialGradient(padX, groundY - 6, 4, padX, groundY - 6, 62);
        glow.addColorStop(0, `rgba(251, 146, 60, ${glowAlpha})`);
        glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(padX, groundY - 6, 62, 0, Math.PI * 2);
        ctx.fill();
      }

      const thrustFactor =
        elapsedS < IGNITION_START_S
          ? Math.max(0, (elapsedS - (IGNITION_START_S - 0.2)) / 0.2) * 0.4
          : Math.max(0.25, 1 - flightProgress * 0.55);

      drawLanderSilhouette(ctx, craftX, craftY, headingAngle, scale, thrustFactor, elapsedS);

      // Status caption
      const statusText =
        elapsedS < IGNITION_START_S
          ? 'Резерв возврата подтверждён · Запуск двигателя возврата…'
          : flightProgress < 0.96
            ? 'Старт с Луны! Курс — Земля'
            : 'Посадочный модуль на курсе возвращения к Земле!';
      ctx.fillStyle = '#bbf7d0';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(statusText, 12, groundY + 24);

      if (elapsedS < ANIMATION_DURATION_S) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [replaySeed, resizeTick]);

  return (
    <div className="return-earth-wrap">
      <canvas
        ref={canvasRef}
        className="return-earth-canvas"
        aria-label="Анимация взлёта Посадочного модуля с Луны к Земле"
      />
      <button
        type="button"
        className="btn btn--secondary btn--small return-earth-replay-btn"
        onClick={() => setReplaySeed((s) => s + 1)}
      >
        ↺ Повторить взлёт
      </button>
    </div>
  );
}
