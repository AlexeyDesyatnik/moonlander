import { useEffect, useRef, useState } from 'react';
import {
  EARTH_MOON_DISTANCE_KM,
  ONE_WAY_LIGHT_DELAY_S,
  ROUND_TRIP_LIGHT_DELAY_S,
  SIMULATION_DT_S,
  type InFlightCommandPacket,
  type InFlightTelemetryPacket,
} from '@moonlander/shared';
import { prepareHiDpiCanvas, readCanvasTheme } from '../utils/canvas.js';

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
  color: string,
  radius: number,
) {
  const tailEndX = x - direction * tailLength;
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.moveTo(x, y - radius * 0.85);
  ctx.lineTo(tailEndX, y);
  ctx.lineTo(x, y + radius * 0.85);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.moveTo(x + direction * (radius + 2.5), y);
  ctx.lineTo(x - direction * (radius * 0.7), y - radius);
  ctx.lineTo(x - direction * (radius * 0.2), y);
  ctx.lineTo(x - direction * (radius * 0.7), y + radius);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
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

    const theme = readCanvasTheme();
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
      ctx.fillStyle = theme.bgConsole;
      ctx.fillRect(0, 0, width, height);

      const earthX = 34;
      const moonX = width - 34;
      const trackLeft = earthX + 22;
      const trackRight = moonX - 22;
      const trackSpan = Math.max(40, trackRight - trackLeft);

      const cmdY = 40;
      const telY = 66;

      // Top distance & light-speed caption
      ctx.fillStyle = theme.textPrimary;
      ctx.font = `600 11px ${theme.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `Земля ↔ Луна: ${EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км · ~${ONE_WAY_LIGHT_DELAY_S.toFixed(1)} с в одну сторону (~${ROUND_TRIP_LIGHT_DELAY_S.toFixed(1)} с отклик)`,
        width / 2,
        13,
      );

      // Earth globe (left)
      const globeCenterY = 53;
      ctx.fillStyle = theme.accentTelemetry;
      ctx.beginPath();
      ctx.arc(earthX, globeCenterY, 14, 0, Math.PI * 2);
      ctx.fill();

      // Small Earth land accent
      ctx.fillStyle = theme.bgConsole;
      ctx.beginPath();
      ctx.ellipse(earthX - 3, globeCenterY - 2, 5, 3.5, -0.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.accentTelemetry;
      ctx.font = `700 10px ${theme.fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText('Земля', earthX, 27);

      // Moon globe (right)
      ctx.fillStyle = theme.textSecondary;
      ctx.beginPath();
      ctx.arc(moonX, globeCenterY, 11.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.bgConsole;
      ctx.beginPath();
      ctx.arc(moonX + 3, globeCenterY - 2, 2.5, 0, Math.PI * 2);
      ctx.arc(moonX - 4, globeCenterY + 3, 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.textPrimary;
      ctx.font = `700 10px ${theme.fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText('Луна', moonX, 27);

      // Command channel track (Earth -> Moon)
      ctx.save();
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = theme.accentAmber;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(trackLeft, cmdY);
      ctx.lineTo(trackRight, cmdY);
      ctx.stroke();

      // Telemetry channel track (Moon -> Earth)
      ctx.strokeStyle = theme.accentTelemetry;
      ctx.beginPath();
      ctx.moveTo(trackLeft, telY);
      ctx.lineTo(trackRight, telY);
      ctx.stroke();

      // Subtle directional chevrons embedded along both channels
      ctx.font = `700 10px ${theme.fontMono}`;
      ctx.textAlign = 'center';
      for (const frac of [0.25, 0.5, 0.75]) {
        const cx = trackLeft + trackSpan * frac;
        ctx.fillStyle = theme.accentAmber;
        ctx.fillText('›', cx, cmdY + 3.5);
        ctx.fillStyle = theme.accentTelemetry;
        ctx.fillText('‹', cx, telY + 3.5);
      }

      ctx.restore();

      const delay = Math.max(0.1, oneWayDelayS);

      if (!isComparisonMode) {
        ctx.font = `600 10px ${theme.fontSans}`;
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.accentAmber;
        ctx.fillText('Команды тяги →', trackLeft, 55);

        ctx.textAlign = 'right';
        ctx.fillStyle = theme.accentTelemetry;
        ctx.fillText('← Телеметрия', trackRight, 55);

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
            theme.accentAmber,
            4.5,
          );

          // Avoid overlapping percentage labels when dragging slider rapidly
          if (Math.abs(x - lastLabelX) >= 30) {
            const label = `${Math.round(pkt.throttlePercent)}%`;
            ctx.font = `700 10px ${theme.fontMono}`;
            const textW = ctx.measureText(label).width;
            const tagWidth = textW + 8;
            const tagX = Math.max(trackLeft, Math.min(trackRight - tagWidth, x - tagWidth / 2));

            ctx.fillStyle = theme.bgConsole;
            ctx.strokeStyle = theme.accentAmber;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(tagX, cmdY - 21, tagWidth, 13, 2);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = theme.accentAmber;
            ctx.textAlign = 'center';
            ctx.fillText(label, tagX + tagWidth / 2, cmdY - 11.5);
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
            theme.accentTelemetry,
            3.5,
          );
        }
      } else {
        // Comparison mode indicator
        ctx.fillStyle = theme.accentTelemetry;
        ctx.font = `600 11px ${theme.fontMono}`;
        ctx.textAlign = 'center';
        ctx.fillText(
          `Повтор сравнения: t = ${earthTimeS.toFixed(1)} с (Земля видит состояние из t = ${Math.max(0, earthTimeS - delay).toFixed(1)} с)`,
          width / 2,
          (cmdY + telY) / 2 + 4,
          trackSpan,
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
