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
  readonly ghostHistory?: readonly TelemetryPoint[] | null;
  readonly cursorTimeS?: number | null;
  readonly panelTitle?: string;
  readonly primaryLegend?: string;
  readonly ghostLegend?: string;
  readonly craft: CraftConfig;
  readonly initialAltitudeM: number;
}

interface SingleChartProps {
  readonly title: string;
  readonly unit: string;
  readonly color: string;
  readonly fillColor?: string;
  readonly ghostColor?: string;
  readonly points: ReadonlyArray<readonly [number, number]>;
  readonly ghostPoints?: ReadonlyArray<readonly [number, number]> | null;
  readonly cursorTimeS?: number | null;
  readonly maxTimeS: number;
  readonly minY: number;
  readonly maxY: number;
  readonly referenceLines?: ReadonlyArray<{
    readonly value: number;
    readonly color: string;
    readonly label: string;
  }>;
}

function findNearestPoint(
  points: ReadonlyArray<readonly [number, number]>,
  targetTimeS: number,
): readonly [number, number] | null {
  if (points.length === 0) {
    return null;
  }
  let best = points[0]!;
  let bestDiff = Math.abs(best[0] - targetTimeS);
  for (let i = 1; i < points.length; i++) {
    const pt = points[i]!;
    const diff = Math.abs(pt[0] - targetTimeS);
    if (diff < bestDiff) {
      best = pt;
      bestDiff = diff;
    }
  }
  return best;
}

function TelemetryChart({
  title,
  unit,
  color,
  fillColor,
  ghostColor = '#22d3ee',
  points,
  ghostPoints = null,
  cursorTimeS = null,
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

    const activePrimary =
      cursorTimeS !== null ? findNearestPoint(points, cursorTimeS) : points[points.length - 1];
    const activeGhost =
      ghostPoints && ghostPoints.length > 0
        ? cursorTimeS !== null
          ? findNearestPoint(ghostPoints, cursorTimeS)
          : ghostPoints[ghostPoints.length - 1]
        : null;

    if (activePrimary) {
      ctx.font = '700 11px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'right';
      if (activeGhost) {
        const ghostText = `Реал: ${activeGhost[1].toFixed(1)}`;
        const primaryText = `Земля: ${activePrimary[1].toFixed(1)} ${unit}`;
        ctx.fillStyle = color;
        ctx.fillText(primaryText, width - padRight, 14);
        const primaryW = ctx.measureText(primaryText).width;
        ctx.fillStyle = ghostColor;
        ctx.fillText(`${ghostText} | `, width - padRight - primaryW, 14);
      } else {
        ctx.fillStyle = color;
        ctx.fillText(`${activePrimary[1].toFixed(1)} ${unit}`, width - padRight, 14);
      }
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

    const drawPolyline = (
      series: ReadonlyArray<readonly [number, number]>,
      strokeColor: string,
      dashed: boolean,
      areaFill?: string,
    ) => {
      if (series.length === 0) {
        return;
      }
      ctx.save();
      ctx.beginPath();
      series.forEach(([t, y], idx) => {
        const px = toX(t);
        const py = toY(Math.max(minY, Math.min(maxY, y)));
        if (idx === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      });
      if (dashed) {
        ctx.setLineDash([5, 3]);
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (areaFill && series.length > 1) {
        const last = series[series.length - 1]!;
        const first = series[0]!;
        ctx.lineTo(toX(last[0]), toY(minY));
        ctx.lineTo(toX(first[0]), toY(minY));
        ctx.closePath();
        ctx.fillStyle = areaFill;
        ctx.fill();
      }
      ctx.restore();
    };

    if (ghostPoints) {
      drawPolyline(ghostPoints, ghostColor, true);
    }
    drawPolyline(points, color, false, fillColor);

    // Interactive replay time cursor
    if (cursorTimeS !== null) {
      const cx = toX(Math.max(0, Math.min(spanT, cursorTimeS)));
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + plotH);
      ctx.stroke();
      ctx.restore();

      const drawDot = (pt: readonly [number, number] | null | undefined, dotColor: string) => {
        if (!pt) {
          return;
        }
        ctx.fillStyle = dotColor;
        ctx.beginPath();
        ctx.arc(toX(pt[0]), toY(Math.max(minY, Math.min(maxY, pt[1]))), 3.5, 0, Math.PI * 2);
        ctx.fill();
      };

      drawDot(activeGhost, ghostColor);
      drawDot(activePrimary, color);
    }

    ctx.restore();
  }, [
    title,
    unit,
    color,
    fillColor,
    ghostColor,
    points,
    ghostPoints,
    cursorTimeS,
    maxTimeS,
    minY,
    maxY,
    referenceLines,
    resizeTick,
  ]);

  return (
    <div className="chart-slot">
      <canvas ref={canvasRef} className="chart-canvas" role="img" aria-label={title} />
    </div>
  );
}

export function TelemetryCharts({
  history,
  ghostHistory = null,
  cursorTimeS = null,
  panelTitle = 'Телеметрия в реальном времени',
  primaryLegend,
  ghostLegend,
  craft,
  initialAltitudeM,
}: TelemetryChartsProps) {
  const latestPrimary = history[history.length - 1]?.timeS ?? 0;
  const latestGhost = ghostHistory?.[ghostHistory.length - 1]?.timeS ?? 0;
  const latestTime = Math.max(latestPrimary, latestGhost);
  const sharedMaxTimeS = Math.max(30, Math.ceil(latestTime / 10) * 10);

  let maxObservedAlt = initialAltitudeM;
  let minObservedSpeed = -5;
  let maxObservedSpeed = 35;

  const scan = (list: readonly TelemetryPoint[]) => {
    for (const pt of list) {
      if (pt.altitudeM > maxObservedAlt) maxObservedAlt = pt.altitudeM;
      if (pt.descentSpeedMs < minObservedSpeed) minObservedSpeed = pt.descentSpeedMs;
      if (pt.descentSpeedMs > maxObservedSpeed) maxObservedSpeed = pt.descentSpeedMs;
    }
  };

  scan(history);
  if (ghostHistory) {
    scan(ghostHistory);
  }

  const altPoints = history.map((p) => [p.timeS, p.altitudeM] as const);
  const speedPoints = history.map((p) => [p.timeS, p.descentSpeedMs] as const);
  const thrustPoints = history.map((p) => [p.timeS, p.thrustN] as const);

  const ghostAltPoints = ghostHistory ? ghostHistory.map((p) => [p.timeS, p.altitudeM] as const) : null;
  const ghostSpeedPoints = ghostHistory
    ? ghostHistory.map((p) => [p.timeS, p.descentSpeedMs] as const)
    : null;
  const ghostThrustPoints = ghostHistory
    ? ghostHistory.map((p) => [p.timeS, p.thrustN] as const)
    : null;

  return (
    <section className="panel panel--grow" aria-label="Синхронные графики телеметрии">
      <div className="charts-header">
        <h2 className="panel-title">{panelTitle}</h2>
        {ghostHistory && primaryLegend && ghostLegend && (
          <div className="chart-legend" aria-label="Легенда сравнения траекторий">
            <span className="legend-item">
              <span className="legend-swatch legend-swatch--solid" />
              {primaryLegend}
            </span>
            <span className="legend-item">
              <span className="legend-swatch legend-swatch--dashed" />
              {ghostLegend}
            </span>
          </div>
        )}
      </div>
      <div className="charts-stack">
        <TelemetryChart
          title="Высота h(t)"
          unit="м"
          color={ghostHistory ? '#f59e0b' : '#38bdf8'}
          fillColor={ghostHistory ? undefined : 'rgba(56, 189, 248, 0.12)'}
          ghostColor="#22d3ee"
          points={altPoints}
          ghostPoints={ghostAltPoints}
          cursorTimeS={cursorTimeS}
          maxTimeS={sharedMaxTimeS}
          minY={0}
          maxY={Math.ceil(maxObservedAlt / 50) * 50}
        />
        <TelemetryChart
          title="Скорость спуска v(t)"
          unit="м/с"
          color={ghostHistory ? '#f59e0b' : '#a78bfa'}
          ghostColor="#22d3ee"
          points={speedPoints}
          ghostPoints={ghostSpeedPoints}
          cursorTimeS={cursorTimeS}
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
          fillColor={ghostHistory ? undefined : 'rgba(245, 158, 11, 0.16)'}
          ghostColor="#22d3ee"
          points={thrustPoints}
          ghostPoints={ghostThrustPoints}
          cursorTimeS={cursorTimeS}
          maxTimeS={sharedMaxTimeS}
          minY={0}
          maxY={craft.maxThrustN}
          referenceLines={
            craft.minThrottlePercent > 0
              ? [
                  {
                    value: (craft.minThrottlePercent / 100) * craft.maxThrustN,
                    color: 'rgba(56, 189, 248, 0.7)',
                    label: `мин. ${craft.minThrottlePercent}%`,
                  },
                ]
              : []
          }
        />
      </div>
    </section>
  );
}
