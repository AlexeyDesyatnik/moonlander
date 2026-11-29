import { useEffect, useRef, useState } from 'react';
import {
  EARTH_MOON_DISTANCE_KM,
  ONE_WAY_LIGHT_DELAY_S,
  ROUND_TRIP_LIGHT_DELAY_S,
  SIMULATION_DT_S,
  type InFlightCommandPacket,
  type InFlightTelemetryPacket,
} from '@moonlander/shared';
import { prepareHiDpiCanvas } from '../utils/canvas.js';

interface EarthMoonLinkProps {
  readonly earthTimeS: number;
  readonly oneWayDelayS: number;
  readonly commandQueue: readonly InFlightCommandPacket[];
  readonly telemetryQueue: readonly InFlightTelemetryPacket[];
  readonly isPaused?: boolean;
  readonly isFinished?: boolean;
  readonly isComparisonMode?: boolean;
}

function isStepModulo(timeS: number, mod: number): boolean {
  return (((Math.round(timeS * 10) % mod) + mod) % mod) === 0;
}

function drawDirectionalPulse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  direction: 1 | -1,
  tailLength: number,
  headColor: string,
  glowColor: string,
  tailZeroColor: string,
  radius: number,
) {
  const tailEndX = x - direction * tailLength;
  const tailGrad = ctx.createLinearGradient(x, y, tailEndX, y);
  tailGrad.addColorStop(0, headColor);
  tailGrad.addColorStop(0.45, glowColor);
  tailGrad.addColorStop(1, tailZeroColor);

  // Tapered comet tail pointing opposite to travel direction
  ctx.fillStyle = tailGrad;
  ctx.beginPath();
  ctx.moveTo(x, y - radius * 0.85);
  ctx.lineTo(tailEndX, y);
  ctx.lineTo(x, y + radius * 0.85);
  ctx.closePath();
  ctx.fill();

  // Outer glow halo
  ctx.fillStyle = glowColor;
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.9, 0, Math.PI * 2);
  ctx.fill();

  // Directional arrowhead / bright core
  ctx.fillStyle = headColor;
  ctx.beginPath();
  ctx.moveTo(x + direction * (radius + 2.5), y);
  ctx.lineTo(x - direction * (radius * 0.7), y - radius);
  ctx.lineTo(x - direction * (radius * 0.2), y);
  ctx.lineTo(x - direction * (radius * 0.7), y + radius);
  ctx.closePath();
  ctx.fill();
}

export function EarthMoonLink({
  earthTimeS,
  oneWayDelayS,
  commandQueue,
  telemetryQueue,
  isPaused = false,
  isFinished = false,
  isComparisonMode = false,
}: EarthMoonLinkProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const lastStepPerfMsRef = useRef<number>(performance.now());

  useEffect(() => {
    lastStepPerfMsRef.current = performance.now();
  }, [earthTimeS]);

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

    const animateLive = !isPaused && !isFinished && !isComparisonMode;
    let rafId = 0;

    const renderFrame = (nowMs: number) => {
      const prepared = prepareHiDpiCanvas(canvas, 420, 82);
      if (!prepared) {
        return;
      }
      const { ctx, width, height } = prepared;

      const subStepS = animateLive
        ? Math.max(0, Math.min(SIMULATION_DT_S, (nowMs - lastStepPerfMsRef.current) / 1000))
        : 0;
      const smoothTimeS = earthTimeS + subStepS;

      // Background
      ctx.fillStyle = '#080f1f';
      ctx.fillRect(0, 0, width, height);

      const earthX = 34;
      const moonX = width - 34;
      const trackLeft = earthX + 22;
      const trackRight = moonX - 22;
      const trackSpan = Math.max(40, trackRight - trackLeft);

      const cmdY = 40;
      const telY = 66;

      // Top distance & light-speed caption
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 10.5px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `Земля ↔ Луна: ${EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км · ~${ONE_WAY_LIGHT_DELAY_S.toFixed(1)} с в одну сторону (~${ROUND_TRIP_LIGHT_DELAY_S.toFixed(1)} с отклик)`,
        width / 2,
        13,
      );

      // Earth globe (left)
      const globeCenterY = 53;
      const earthGrad = ctx.createRadialGradient(
        earthX - 4,
        globeCenterY - 4,
        2,
        earthX,
        globeCenterY,
        16,
      );
      earthGrad.addColorStop(0, '#38bdf8');
      earthGrad.addColorStop(0.6, '#1d4ed8');
      earthGrad.addColorStop(1, '#0f295c');
      ctx.fillStyle = earthGrad;
      ctx.beginPath();
      ctx.arc(earthX, globeCenterY, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Small Earth land accent
      ctx.fillStyle = 'rgba(34, 197, 94, 0.7)';
      ctx.beginPath();
      ctx.ellipse(earthX - 3, globeCenterY - 2, 5, 3.5, -0.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#93c5fd';
      ctx.font = '700 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Земля', earthX, 27);

      // Moon globe (right)
      const moonGrad = ctx.createRadialGradient(
        moonX - 3,
        globeCenterY - 3,
        2,
        moonX,
        globeCenterY,
        13,
      );
      moonGrad.addColorStop(0, '#e2e8f0');
      moonGrad.addColorStop(0.7, '#94a3b8');
      moonGrad.addColorStop(1, '#475569');
      ctx.fillStyle = moonGrad;
      ctx.beginPath();
      ctx.arc(moonX, globeCenterY, 11.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.arc(moonX + 3, globeCenterY - 2, 2.5, 0, Math.PI * 2);
      ctx.arc(moonX - 4, globeCenterY + 3, 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Луна', moonX, 27);

      // Command channel track (Earth -> Moon)
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(trackLeft, cmdY);
      ctx.lineTo(trackRight, cmdY);
      ctx.stroke();

      // Telemetry channel track (Moon -> Earth)
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.beginPath();
      ctx.moveTo(trackLeft, telY);
      ctx.lineTo(trackRight, telY);
      ctx.stroke();
      ctx.restore();

      // Subtle directional chevrons embedded along both channels
      ctx.font = '700 10px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      for (const frac of [0.25, 0.5, 0.75]) {
        const cx = trackLeft + trackSpan * frac;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
        ctx.fillText('›', cx, cmdY + 3.5);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.24)';
        ctx.fillText('‹', cx, telY + 3.5);
      }

      // Channel labels placed cleanly in the open middle lane
      ctx.font = '600 9.5px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(253, 230, 138, 0.75)';
      ctx.fillText('Команды тяги →', trackLeft, 55);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(165, 243, 252, 0.75)';
      ctx.fillText('← Телеметрия', trackRight, 55);

      const delay = Math.max(0.1, oneWayDelayS);

      if (!isComparisonMode) {
        // 1. ONLY real operator commands (isChange) travel Earth -> Moon
        const activeCommands = commandQueue.filter((pkt) => pkt.isChange);
        let lastLabelX = -Infinity;

        // Render oldest-to-newest so newer commands sit cleanly on top
        for (const pkt of activeCommands) {
          const progress = Math.max(0, Math.min(1, (smoothTimeS - pkt.sentAtS) / delay));
          const x = trackLeft + progress * trackSpan;

          drawDirectionalPulse(
            ctx,
            x,
            cmdY,
            1,
            Math.min(34, Math.max(10, x - trackLeft)),
            '#fbbf24',
            'rgba(245, 158, 11, 0.34)',
            'rgba(245, 158, 11, 0)',
            4.5,
          );

          // Avoid overlapping percentage labels when dragging slider rapidly
          if (Math.abs(x - lastLabelX) >= 30) {
            const label = `${Math.round(pkt.throttlePercent)}%`;
            ctx.font = '700 10px ui-monospace, Consolas, monospace';
            const textW = ctx.measureText(label).width;
            const pillW = textW + 8;
            const pillX = Math.max(trackLeft, Math.min(trackRight - pillW, x - pillW / 2));

            ctx.fillStyle = 'rgba(245, 158, 11, 0.26)';
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(pillX, cmdY - 21, pillW, 13, 4);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#fef3c7';
            ctx.textAlign = 'center';
            ctx.fillText(label, pillX + pillW / 2, cmdY - 11.5);
            lastLabelX = x;
          }
        }

        // 2. Well-spaced telemetry pulses (every 0.4 s) smoothly gliding Moon -> Earth
        // Strictly neutral cyan during live flight to preserve causality
        for (const pkt of telemetryQueue) {
          if (!isStepModulo(pkt.emittedAtS, 4)) {
            continue;
          }
          const progress = Math.max(0, Math.min(1, (smoothTimeS - pkt.emittedAtS) / delay));
          const x = trackRight - progress * trackSpan;

          drawDirectionalPulse(
            ctx,
            x,
            telY,
            -1,
            Math.min(30, Math.max(8, trackRight - x)),
            '#22d3ee',
            'rgba(34, 211, 238, 0.28)',
            'rgba(34, 211, 238, 0)',
            3.5,
          );
        }
      } else {
        // Comparison mode indicator
        ctx.fillStyle = '#a5f3fc';
        ctx.font = '600 10.5px ui-monospace, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `Повтор сравнения: t = ${earthTimeS.toFixed(1)} с (Земля видит состояние из t = ${Math.max(0, earthTimeS - delay).toFixed(1)} с)`,
          width / 2,
          (cmdY + telY) / 2 + 4,
        );
      }

      ctx.restore();

      if (animateLive) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(performance.now());
    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    earthTimeS,
    oneWayDelayS,
    commandQueue,
    telemetryQueue,
    isPaused,
    isFinished,
    isComparisonMode,
    resizeTick,
  ]);

  return (
    <div className="earth-moon-link-wrap">
      <canvas
        ref={canvasRef}
        className="earth-moon-link-canvas"
        role="img"
        aria-label="Линия радиосвязи Земля — Луна (384 400 км) с движущимися пакетами команд и телеметрии"
      />
    </div>
  );
}
