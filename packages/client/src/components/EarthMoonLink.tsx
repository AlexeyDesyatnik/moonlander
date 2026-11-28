import { useEffect, useRef, useState } from 'react';
import {
  EARTH_MOON_DISTANCE_KM,
  ONE_WAY_LIGHT_DELAY_S,
  ROUND_TRIP_LIGHT_DELAY_S,
  type InFlightCommandPacket,
  type InFlightTelemetryPacket,
} from '@moonlander/shared';
import { prepareHiDpiCanvas } from '../utils/canvas.js';

interface EarthMoonLinkProps {
  readonly earthTimeS: number;
  readonly oneWayDelayS: number;
  readonly commandQueue: readonly InFlightCommandPacket[];
  readonly telemetryQueue: readonly InFlightTelemetryPacket[];
  readonly isComparisonMode?: boolean;
}

export function EarthMoonLink({
  earthTimeS,
  oneWayDelayS,
  commandQueue,
  telemetryQueue,
  isComparisonMode = false,
}: EarthMoonLinkProps) {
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
    const prepared = prepareHiDpiCanvas(canvas, 420, 74);
    if (!prepared) {
      return;
    }
    const { ctx, width, height } = prepared;

    // Background
    ctx.fillStyle = '#080f1f';
    ctx.fillRect(0, 0, width, height);

    const earthX = 34;
    const moonX = width - 34;
    const trackLeft = earthX + 22;
    const trackRight = moonX - 22;
    const trackSpan = Math.max(40, trackRight - trackLeft);

    const cmdY = 35;
    const telY = 56;

    // Top distance & light-speed caption
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 10.5px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `Земля ↔ Луна: ${EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км · ~${ONE_WAY_LIGHT_DELAY_S.toFixed(1)} с в одну сторону (~${ROUND_TRIP_LIGHT_DELAY_S.toFixed(1)} с отклик)`,
      width / 2,
      14,
    );

    // Earth globe (left)
    const earthGrad = ctx.createRadialGradient(earthX - 4, height / 2 + 2, 2, earthX, height / 2 + 6, 16);
    earthGrad.addColorStop(0, '#38bdf8');
    earthGrad.addColorStop(0.6, '#1d4ed8');
    earthGrad.addColorStop(1, '#0f295c');
    ctx.fillStyle = earthGrad;
    ctx.beginPath();
    ctx.arc(earthX, height / 2 + 7, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Small Earth land accent
    ctx.fillStyle = 'rgba(34, 197, 94, 0.7)';
    ctx.beginPath();
    ctx.ellipse(earthX - 3, height / 2 + 4, 5, 3.5, -0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#93c5fd';
    ctx.font = '700 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Земля', earthX, 16);

    // Moon globe (right)
    const moonGrad = ctx.createRadialGradient(moonX - 3, height / 2 + 3, 2, moonX, height / 2 + 7, 13);
    moonGrad.addColorStop(0, '#e2e8f0');
    moonGrad.addColorStop(0.7, '#94a3b8');
    moonGrad.addColorStop(1, '#475569');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, height / 2 + 7, 11.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(moonX + 3, height / 2 + 5, 2.5, 0, Math.PI * 2);
    ctx.arc(moonX - 4, height / 2 + 10, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Луна', moonX, 16);

    // Command channel line (Earth -> Moon, amber)
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(trackLeft, cmdY);
    ctx.lineTo(trackRight, cmdY);
    ctx.stroke();
    ctx.restore();

    // Telemetry channel line (Moon -> Earth, cyan)
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(trackLeft, telY);
    ctx.lineTo(trackRight, telY);
    ctx.stroke();
    ctx.restore();

    // Channel labels
    ctx.font = '600 9.5px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(253, 230, 138, 0.85)';
    ctx.fillText('Команды тяги →', trackLeft, cmdY - 6);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(165, 243, 252, 0.85)';
    ctx.fillText('← Телеметрия датчиков', trackRight, telY + 13);

    const delay = Math.max(0.1, oneWayDelayS);
    const isStepModulo = (timeS: number, mod: number) =>
      ((Math.round(timeS * 10) % mod) + mod) % mod === 0;

    // Command pulses traveling left -> right (Earth -> Moon)
    if (!isComparisonMode) {
      commandQueue.forEach((pkt) => {
        const progress = Math.max(0, Math.min(1, (earthTimeS - pkt.sentAtS) / delay));
        const x = trackLeft + progress * trackSpan;

        if (pkt.isChange) {
          // Prominent glowing command change pulse
          ctx.fillStyle = 'rgba(245, 158, 11, 0.30)';
          ctx.beginPath();
          ctx.arc(x, cmdY, 8.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(x, cmdY, 4.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#fef3c7';
          ctx.font = '700 9.5px ui-monospace, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.round(pkt.throttlePercent)}%`, x, cmdY - 9);
        } else if (isStepModulo(pkt.sentAtS, 3)) {
          // Steady carrier dot moving smoothly by packet timestamp
          ctx.fillStyle =
            pkt.throttlePercent > 0 ? 'rgba(245, 158, 11, 0.72)' : 'rgba(148, 163, 184, 0.45)';
          ctx.beginPath();
          ctx.arc(x, cmdY, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // Telemetry pulses traveling right -> left (Moon -> Earth)
      // Strictly neutral cyan during live flight to preserve causality (Earth cannot see outcome early)
      telemetryQueue.forEach((pkt) => {
        if (!isStepModulo(pkt.emittedAtS, 2)) {
          return;
        }
        const progress = Math.max(0, Math.min(1, (earthTimeS - pkt.emittedAtS) / delay));
        const x = trackRight - progress * trackSpan;

        ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
        ctx.beginPath();
        ctx.arc(x, telY, 5.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.arc(x, telY, 2.7, 0, Math.PI * 2);
        ctx.fill();
      });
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
  }, [earthTimeS, oneWayDelayS, commandQueue, telemetryQueue, isComparisonMode, resizeTick]);

  return (
    <div className="earth-moon-link-wrap">
      <canvas
        ref={canvasRef}
        className="earth-moon-link-canvas"
        aria-label="Линия радиосвязи Земля — Луна (384 400 км) с движущимися пакетами команд и телеметрии"
      />
    </div>
  );
}
