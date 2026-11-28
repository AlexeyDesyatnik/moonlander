import { useEffect, useRef, useState } from 'react';
import type { CraftConfig } from '@moonlander/shared';
import { prepareHiDpiCanvas } from '../utils/canvas.js';

export interface TelemetryPoint {
  readonly timeS: number;
  readonly altitudeM: number;
  readonly descentSpeedMs: number;
  readonly thrustN: number;
}

interface TelemetryChartsProps {
  readonly history: readonly TelemetryPoint[];
  readonly craft: CraftConfig;
  readonly initialAltitudeM: number;
}

interface SingleChartProps {
  readonly title: string;
  readonly unit: string;
  readonly color: string;
  readonly fillColor?: string;
  readonly points: ReadonlyArray<readonly [number, number]>;
  readonly maxTimeS: number;
  readonly minY: number;
  readonly maxY: number;
  readonly referenceLines?: ReadonlyArray<{
    readonly value: number;
    readonly color: string;
    readonly label: string;
  }>;
}

function TelemetryChart({
  title,
  unit,
  color,
  fillColor,
  points,
  maxTimeS,
  minY,
  maxY,
  referenceLines = [],
}: SingleChartProps) {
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
    const prepared = prepareHiDpiCanvas(canvas, 320, 150);
    if (!prepared) {
      return;
    }
    const { ctx, width, height } = prepared;

    ctx.fillStyle = '#080d18';
    ctx.fillRect(0, 0, width, height);

    const padLeft = 46;
    const padRight = 12;
    const padTop = 22;
    const padBottom = 20;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);
    const spanY = Math.max(1e-6, maxY - minY);
    const spanT = Math.max(10, maxTimeS);

    const toX = (t: number) => padLeft + (t / spanT) * plotW;
    const toY = (y: number) => padTop + (1 - (y - minY) / spanY) * plotH;

    // Header
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(title, padLeft, 14);

    const latest = points[points.length - 1];
    if (latest) {
      ctx.fillStyle = color;
      ctx.font = '700 11px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${latest[1].toFixed(1)} ${unit}`, width - padRight, 14);
    }

    // Plot frame & Y labels
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    ctx.fillStyle = '#64748b';
    ctx.font = '10px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(maxY.toFixed(0), padLeft - 5, padTop + 8);
    ctx.fillText(minY.toFixed(0), padLeft - 5, padTop + plotH);

    // X time axis labels
    ctx.textAlign = 'left';
    ctx.fillText('0 с', padLeft, height - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`${spanT.toFixed(0)} с`, width - padRight, height - 5);

    // Reference lines
    for (const ref of referenceLines) {
      if (ref.value < minY || ref.value > maxY) {
        continue;
      }
      const ry = toY(ref.value);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = ref.color;
      ctx.beginPath();
      ctx.moveTo(padLeft, ry);
      ctx.lineTo(padLeft + plotW, ry);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = ref.color;
      ctx.font = '10px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(ref.label, padLeft + 4, Math.max(padTop + 10, ry - 3));
    }

    // Series line
    if (points.length > 0) {
      ctx.beginPath();
      points.forEach(([t, y], idx) => {
        const px = toX(t);
        const py = toY(Math.max(minY, Math.min(maxY, y)));
        if (idx === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      });

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (fillColor && points.length > 1) {
        const last = points[points.length - 1]!;
        const first = points[0]!;
        ctx.lineTo(toX(last[0]), toY(minY));
        ctx.lineTo(toX(first[0]), toY(minY));
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();
      }
    }

    ctx.restore();
  }, [title, unit, color, fillColor, points, maxTimeS, minY, maxY, referenceLines, resizeTick]);

  return (
    <div className="chart-slot">
      <canvas ref={canvasRef} className="chart-canvas" aria-label={title} />
    </div>
  );
}

export function TelemetryCharts({ history, craft, initialAltitudeM }: TelemetryChartsProps) {
  const latestTime = history[history.length - 1]?.timeS ?? 0;
  const sharedMaxTimeS = Math.max(30, Math.ceil(latestTime / 10) * 10);

  let maxObservedAlt = initialAltitudeM;
  let minObservedSpeed = -5;
  let maxObservedSpeed = 35;

  for (const pt of history) {
    if (pt.altitudeM > maxObservedAlt) maxObservedAlt = pt.altitudeM;
    if (pt.descentSpeedMs < minObservedSpeed) minObservedSpeed = pt.descentSpeedMs;
    if (pt.descentSpeedMs > maxObservedSpeed) maxObservedSpeed = pt.descentSpeedMs;
  }

  const altPoints = history.map((p) => [p.timeS, p.altitudeM] as const);
  const speedPoints = history.map((p) => [p.timeS, p.descentSpeedMs] as const);
  const thrustPoints = history.map((p) => [p.timeS, p.thrustN] as const);

  return (
    <section className="panel panel--grow" aria-label="Синхронные графики телеметрии">
      <h2 className="panel-title">Телеметрия в реальном времени</h2>
      <div className="charts-stack">
        <TelemetryChart
          title="Высота h(t)"
          unit="м"
          color="#38bdf8"
          fillColor="rgba(56, 189, 248, 0.12)"
          points={altPoints}
          maxTimeS={sharedMaxTimeS}
          minY={0}
          maxY={Math.ceil(maxObservedAlt / 50) * 50}
        />
        <TelemetryChart
          title="Скорость спуска v(t)"
          unit="м/с"
          color="#a78bfa"
          points={speedPoints}
          maxTimeS={sharedMaxTimeS}
          minY={Math.floor(minObservedSpeed / 5) * 5}
          maxY={Math.ceil(maxObservedSpeed / 5) * 5}
          referenceLines={[
            { value: 0, color: 'rgba(148, 163, 184, 0.55)', label: '0 м/с' },
            {
              value: craft.softLandingMaxSpeedMs,
              color: 'rgba(34, 197, 94, 0.75)',
              label: `порог ${craft.softLandingMaxSpeedMs} м/с`,
            },
          ]}
        />
        <TelemetryChart
          title="Тяга F(t)"
          unit="Н"
          color="#f59e0b"
          fillColor="rgba(245, 158, 11, 0.16)"
          points={thrustPoints}
          maxTimeS={sharedMaxTimeS}
          minY={0}
          maxY={craft.maxThrustN}
        />
      </div>
    </section>
  );
}
