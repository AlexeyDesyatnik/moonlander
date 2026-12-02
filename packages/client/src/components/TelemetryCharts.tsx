import { useEffect, useRef } from 'react';
import type { CraftConfig } from '@moonlander/shared';
import { prepareHiDpiCanvas, readCanvasTheme, useCanvasLayout, type CanvasTheme } from '../utils/canvas.js';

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

type SeriesColor = keyof Pick<CanvasTheme, 'accentAmber' | 'accentTelemetry'>;
type ReferenceColor = keyof Pick<CanvasTheme, 'textMuted' | 'statusOk' | 'accentTelemetry'>;

interface SingleChartProps {
  readonly title: string;
  readonly unit: string;
  readonly color: SeriesColor;
  readonly fillArea?: boolean;
  readonly points: ReadonlyArray<readonly [number, number]>;
  readonly ghostPoints?: ReadonlyArray<readonly [number, number]> | null;
  readonly cursorTimeS?: number | null;
  readonly maxTimeS: number;
  readonly minY: number;
  readonly maxY: number;
  readonly referenceLines?: ReadonlyArray<{
    readonly value: number;
    readonly color: ReferenceColor;
    readonly label: string;
  }>;
  readonly safeBand?: {
    readonly from: number;
    readonly to: number;
  };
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
  fillArea = false,
  points,
  ghostPoints = null,
  cursorTimeS = null,
  maxTimeS,
  minY,
  maxY,
  referenceLines = [],
  safeBand,
}: SingleChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasLayout = useCanvasLayout(canvasRef);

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

    const theme = readCanvasTheme();
    const primaryColor = theme[color];
    const ghostColor = theme.accentTelemetry;

    ctx.fillStyle = theme.bgVoid;
    ctx.fillRect(0, 0, width, height);

    const activePrimary =
      cursorTimeS !== null ? findNearestPoint(points, cursorTimeS) : points[points.length - 1];
    const activeGhost =
      ghostPoints && ghostPoints.length > 0
        ? cursorTimeS !== null
          ? findNearestPoint(ghostPoints, cursorTimeS)
          : ghostPoints[ghostPoints.length - 1]
        : null;

    const padLeft = 46;
    const padRight = 12;
    const padTop = activeGhost ? 33 : 22;
    const padBottom = 20;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);
    const spanY = Math.max(1e-6, maxY - minY);
    const spanT = Math.max(10, maxTimeS);

    const toX = (t: number) => padLeft + (t / spanT) * plotW;
    const toY = (y: number) => padTop + (1 - (y - minY) / spanY) * plotH;

    // Header
    ctx.fillStyle = theme.textPrimary;
    ctx.font = `600 11px ${theme.fontSans}`;
    ctx.textAlign = 'left';
    ctx.fillText(title, padLeft, 14);

    if (activePrimary) {
      ctx.font = `700 11px ${theme.fontMono}`;
      ctx.textAlign = 'right';
      if (activeGhost) {
        const ghostText = `Реал: ${activeGhost[1].toFixed(1)}`;
        const primaryText = `Земля: ${activePrimary[1].toFixed(1)} ${unit}`;
        ctx.fillStyle = primaryColor;
        ctx.fillText(primaryText, width - padRight, 25);
        const primaryW = ctx.measureText(primaryText).width;
        ctx.fillStyle = ghostColor;
        ctx.fillText(`${ghostText} | `, width - padRight - primaryW, 25);
      } else {
        ctx.fillStyle = primaryColor;
        ctx.fillText(`${activePrimary[1].toFixed(1)} ${unit}`, width - padRight, 14);
      }
    }

    // Plot frame, subtle interior grid & Y labels
    ctx.save();
    ctx.strokeStyle = theme.borderHairline;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.42;
    ctx.setLineDash([2, 4]);
    for (let g = 1; g <= 3; g++) {
      const gy = padTop + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(padLeft, gy);
      ctx.lineTo(padLeft + plotW, gy);
      ctx.stroke();

      const gx = padLeft + (plotW * g) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, padTop);
      ctx.lineTo(gx, padTop + plotH);
      ctx.stroke();
    }
    ctx.restore();

    // Optional safe landing speed corridor shading
    if (safeBand) {
      const yTop = toY(Math.max(minY, Math.min(maxY, safeBand.to)));
      const yBot = toY(Math.max(minY, Math.min(maxY, safeBand.from)));
      if (yBot > yTop) {
        ctx.save();
        ctx.fillStyle = theme.statusOk;
        ctx.globalAlpha = 0.085;
        ctx.fillRect(padLeft + 1, yTop, plotW - 2, yBot - yTop);
        ctx.restore();
      }
    }

    ctx.strokeStyle = theme.borderHairline;
    ctx.lineWidth = 1;
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    ctx.fillStyle = theme.textMuted;
    ctx.font = `10px ${theme.fontMono}`;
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
      ctx.strokeStyle = theme[ref.color];
      ctx.beginPath();
      ctx.moveTo(padLeft, ry);
      ctx.lineTo(padLeft + plotW, ry);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = theme[ref.color];
      ctx.font = `10px ${theme.fontMono}`;
      ctx.textAlign = 'left';
      ctx.fillText(ref.label, padLeft + 4, Math.max(padTop + 10, ry - 3));
    }

    const drawPolyline = (
      series: ReadonlyArray<readonly [number, number]>,
      strokeColor: string,
      dashed: boolean,
      fill = false,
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
      ctx.lineJoin = 'round';
      ctx.stroke();

      if (fill && series.length > 1) {
        const last = series[series.length - 1]!;
        const first = series[0]!;
        ctx.lineTo(toX(last[0]), toY(minY));
        ctx.lineTo(toX(first[0]), toY(minY));
        ctx.closePath();
        const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
        areaGrad.addColorStop(0, strokeColor);
        areaGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = areaGrad;
        ctx.globalAlpha = 0.22;
        ctx.fill();
      }
      ctx.restore();
    };

    if (ghostPoints) {
      drawPolyline(ghostPoints, ghostColor, true);
    }
    drawPolyline(points, primaryColor, false, fillArea);

    const drawLiveHeadDot = (pt: readonly [number, number] | null | undefined, dotColor: string) => {
      if (!pt) {
        return;
      }
      const dx = toX(pt[0]);
      const dy = toY(Math.max(minY, Math.min(maxY, pt[1])));
      ctx.save();
      ctx.fillStyle = dotColor;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(dx, dy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(dx, dy, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // Interactive replay time cursor
    if (cursorTimeS !== null) {
      const cx = toX(Math.max(0, Math.min(spanT, cursorTimeS)));
      ctx.save();
      ctx.strokeStyle = theme.textMuted;
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + plotH);
      ctx.stroke();
      ctx.restore();

      drawLiveHeadDot(activeGhost, ghostColor);
      drawLiveHeadDot(activePrimary, primaryColor);
    } else {
      drawLiveHeadDot(activeGhost, ghostColor);
      drawLiveHeadDot(activePrimary, primaryColor);
    }

    ctx.restore();
  }, [
    title,
    unit,
    color,
    fillArea,
    points,
    ghostPoints,
    cursorTimeS,
    maxTimeS,
    minY,
    maxY,
    referenceLines,
    safeBand,
    canvasLayout,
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
          color={ghostHistory ? 'accentAmber' : 'accentTelemetry'}
          fillArea={!ghostHistory}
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
          color={ghostHistory ? 'accentAmber' : 'accentTelemetry'}
          points={speedPoints}
          ghostPoints={ghostSpeedPoints}
          cursorTimeS={cursorTimeS}
          maxTimeS={sharedMaxTimeS}
          minY={Math.floor(minObservedSpeed / 5) * 5}
          maxY={Math.ceil(maxObservedSpeed / 5) * 5}
          safeBand={{ from: 0, to: craft.softLandingMaxSpeedMs }}
          referenceLines={[
            { value: 0, color: 'textMuted', label: '0 м/с' },
            {
              value: craft.softLandingMaxSpeedMs,
              color: 'statusOk',
              label: `порог ${craft.softLandingMaxSpeedMs} м/с`,
            },
          ]}
        />
        <TelemetryChart
          title="Тяга F(t)"
          unit="Н"
          color="accentAmber"
          fillArea={!ghostHistory}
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
                    color: 'accentTelemetry',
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
