import { useEffect, useRef, useState } from 'react';
import { EARTH_MOON_DISTANCE_KM } from '@moonlander/shared';
import { drawLanderSilhouette, prepareHiDpiCanvas, readCanvasTheme } from '../utils/canvas.js';

const ANIMATION_DURATION_S = 6.0;
const IGNITION_START_S = 0.85;
const SPOOL_START_S = 0.35;

interface AscentSample {
  readonly x: number;
  readonly y: number;
  readonly headingAngle: number;
}

function sampleAscentCurve(
  s: number,
  padX: number,
  groundY: number,
  endX: number,
  endY: number,
): AscentSample {
  const dxTotal = endX - padX;
  const dyTotal = groundY - endY;
  const arcLift = 26;
  const oneMinusS = 1 - s;

  const x = padX + dxTotal * (s * s * s * (1.4 - 0.4 * s));
  const dxDs = dxTotal * (4.2 * s * s - 1.6 * s * s * s);
  const y =
    groundY -
    dyTotal * (1 - Math.pow(oneMinusS, 2.4)) -
    arcLift * s * s * oneMinusS;
  const dyDs =
    -2.4 * dyTotal * Math.pow(oneMinusS, 1.4) - arcLift * (2 * s - 3 * s * s);

  const headingAngle = s <= 1e-5 ? 0 : Math.atan2(dyDs, dxDs) + Math.PI / 2;
  return { x, y, headingAngle };
}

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

export function ReturnToEarthCanvas() {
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
    const theme = readCanvasTheme();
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

      ctx.fillStyle = theme.bgVoid;
      ctx.fillRect(0, 0, width, height);

      // Stars
      ctx.fillStyle = theme.textMuted;
      for (const [sx, sy, r] of RETURN_STARS) {
        ctx.beginPath();
        ctx.arc(sx * width, sy * height, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Earth in upper-right sky
      const earthX = width * 0.82;
      const earthY = height * 0.25;
      const earthR = Math.min(34, Math.max(22, height * 0.13));

      ctx.fillStyle = theme.accentTelemetry;
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR, 0, Math.PI * 2);
      ctx.fill();

      // Continents
      ctx.fillStyle = theme.bgConsole;
      ctx.beginPath();
      ctx.ellipse(earthX - earthR * 0.25, earthY - earthR * 0.1, earthR * 0.32, earthR * 0.2, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(earthX + earthR * 0.24, earthY + earthR * 0.18, earthR * 0.24, earthR * 0.16, 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.accentTelemetry;
      ctx.font = `600 11px ${theme.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText(`Земля · ${EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км`, earthX, earthY + earthR + 15);

      // Lunar surface & launch pad at lower left
      const groundY = height - 40;
      const padX = width * 0.2;
      ctx.fillStyle = theme.bgConsole;
      ctx.fillRect(0, groundY, width, height - groundY);
      ctx.strokeStyle = theme.borderStrong;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      ctx.lineTo(width, groundY);
      ctx.stroke();

      ctx.fillStyle = theme.textMuted;
      ctx.fillRect(padX - 46, groundY - 4, 92, 6);
      ctx.fillStyle = theme.statusOk;
      ctx.fillRect(padX - 42, groundY - 6, 8, 4);
      ctx.fillRect(padX + 34, groundY - 6, 8, 4);

      // Trajectory arc from pad toward Earth (C^2 vertical liftoff -> smooth gravity turn)
      const endX = earthX - earthR * 0.35;
      const endY = earthY + earthR * 0.08;
      const tau =
        elapsedS <= IGNITION_START_S
          ? 0
          : Math.min(1, (elapsedS - IGNITION_START_S) / (ANIMATION_DURATION_S - IGNITION_START_S));
      const s = tau === 0 ? 0 : Math.pow(tau, 2.1) * (1.7 - 0.7 * tau);

      ctx.save();
      ctx.strokeStyle = theme.accentTelemetry;
      ctx.globalAlpha = 0.35;
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const guideSteps = 48;
      for (let k = 0; k <= guideSteps; k += 1) {
        const pt = sampleAscentCurve(k / guideSteps, padX, groundY, endX, endY);
        if (k === 0) {
          ctx.moveTo(pt.x, pt.y);
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Perspective shrink & smoothstep fade-out into deep space near Earth
      const scale = Math.max(0.12, 1 - 0.88 * Math.pow(s, 0.85));
      const fadeT = Math.max(0, Math.min(1, (s - 0.68) / 0.28));
      const craftAlpha = 1 - fadeT * fadeT * (3 - 2 * fadeT);

      // Exhaust wake along the traversed segment
      if (s > 0.01 && craftAlpha > 0.01) {
        const sTail = Math.max(0, s - 0.22);
        ctx.save();
        ctx.strokeStyle = theme.accentAmber;
        ctx.globalAlpha = 0.42 * craftAlpha;
        ctx.lineWidth = Math.max(1.5, 4 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        const wakeSteps = 20;
        for (let k = 0; k <= wakeSteps; k += 1) {
          const sk = sTail + ((s - sTail) * k) / wakeSteps;
          const pt = sampleAscentCurve(sk, padX, groundY, endX, endY);
          if (k === 0) {
            ctx.moveTo(pt.x, pt.y);
          } else {
            ctx.lineTo(pt.x, pt.y);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // Pad ignition and lunar dust during spool-up and early climb
      if (elapsedS >= SPOOL_START_S && s < 0.28) {
        const spoolProgress = Math.min(1, (elapsedS - SPOOL_START_S) / (IGNITION_START_S - SPOOL_START_S));
        const blastAlpha =
          s === 0 ? 0.65 * spoolProgress : Math.max(0, 0.65 * (1 - s / 0.28));
        ctx.save();
        ctx.globalAlpha = blastAlpha;
        ctx.fillStyle = theme.accentAmber;
        ctx.fillRect(padX - 18, groundY - 5, 36, 4);
        const dustSpan = 18 + 54 * Math.min(1, (elapsedS - SPOOL_START_S) / 1.4);
        const dustAlpha = 0.26 * blastAlpha;
        ctx.globalAlpha = dustAlpha;
        ctx.fillStyle = theme.textSecondary;
        ctx.beginPath();
        ctx.ellipse(padX - dustSpan, groundY - 3, 20 + dustSpan * 0.25, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(padX + dustSpan, groundY - 3, 20 + dustSpan * 0.25, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Arrival pulse ring around Earth as the craft vanishes into orbit
      if (s > 0.82) {
        const pulseT = Math.min(1, (s - 0.82) / 0.18);
        const ringAlpha = 0.55 * Math.sin(pulseT * Math.PI * 0.85);
        const ringRadius = earthR * (1.1 + 0.55 * pulseT);
        ctx.save();
        ctx.strokeStyle = theme.statusOk;
        ctx.globalAlpha = Math.max(0.12, ringAlpha);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(earthX, earthY, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const craftPose = sampleAscentCurve(s, padX, groundY, endX, endY);
      const thrustFactor =
        elapsedS < IGNITION_START_S
          ? Math.max(0, (elapsedS - SPOOL_START_S) / (IGNITION_START_S - SPOOL_START_S)) * 0.5
          : Math.max(0.3, 1 - s * 0.55);

      const flicker = 0.9 + 0.2 * Math.abs(Math.sin(elapsedS * 44));
      drawLanderSilhouette(ctx, theme, {
        x: craftPose.x,
        y: craftPose.y,
        angle: craftPose.headingAngle,
        scale,
        alpha: craftAlpha,
        plumeLength: thrustFactor > 0.02 ? thrustFactor * 72 * flicker : 0,
      });

      // Status caption
      const statusText =
        elapsedS < IGNITION_START_S
          ? 'Резерв возврата подтверждён · Запуск маршевого двигателя…'
          : s < 0.18
            ? 'Вертикальный подъём со стартовой площадки…'
            : s < 0.94
              ? 'Гравитационный разворот · Курс — Земля'
              : 'Посадочный модуль ушёл на траекторию возвращения к Земле!';
      ctx.fillStyle = theme.statusOk;
      ctx.font = `700 12px ${theme.fontSans}`;
      ctx.textAlign = 'left';
      ctx.fillText(statusText, 12, groundY + 24);

      ctx.restore();

      if (elapsedS < ANIMATION_DURATION_S) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [resizeTick]);

  return (
    <div className="return-earth-wrap">
      <canvas
        ref={canvasRef}
        className="return-earth-canvas"
        role="img"
        aria-label="Анимация взлёта посадочного модуля с Луны к Земле"
      />
    </div>
  );
}
