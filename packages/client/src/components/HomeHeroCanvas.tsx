import { useEffect, useRef } from 'react';
import {
  drawLanderSilhouette,
  prepareHiDpiCanvas,
  readCanvasTheme,
  useCanvasLayout,
} from '../utils/canvas.js';
import { drawPlanetDisc } from '../utils/earthMoonIllustrations.js';
import { drawLunarTerrain } from '../utils/lunarTerrain.js';

const HERO_STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.44, 0.16, 1.1, 0.55],
  [0.49, 0.34, 0.9, 0.4],
  [0.53, 0.11, 1.3, 0.72],
  [0.58, 0.42, 1.0, 0.48],
  [0.61, 0.21, 1.5, 0.85],
  [0.65, 0.09, 0.9, 0.5],
  [0.68, 0.31, 1.1, 0.6],
  [0.71, 0.15, 1.0, 0.45],
  [0.76, 0.08, 1.4, 0.75],
  [0.80, 0.24, 0.9, 0.5],
  [0.83, 0.12, 1.2, 0.65],
  [0.86, 0.44, 1.0, 0.45],
  [0.95, 0.14, 1.3, 0.78],
  [0.97, 0.38, 1.0, 0.52],
  [0.47, 0.62, 0.9, 0.35],
  [0.55, 0.58, 1.1, 0.45],
  [0.63, 0.53, 0.85, 0.42],
  [0.84, 0.56, 1.0, 0.4],
  [0.93, 0.52, 1.2, 0.58],
];

export function HomeHeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasLayout = useCanvasLayout(canvasRef);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const theme = readCanvasTheme();
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let disposed = false;

    const render = (nowMs: number) => {
      const prepared = prepareHiDpiCanvas(canvas, 1120, 152);
      if (!prepared) {
        return;
      }
      const { ctx, width, height } = prepared;
      const t = reducedMotion ? 0 : nowMs / 1000;

      // Deep space backdrop
      ctx.fillStyle = theme.bgVoid;
      ctx.fillRect(0, 0, width, height);

      // Subtle atmospheric telemetry sheen in the upper-right sky
      ctx.save();
      const skyGlow = ctx.createRadialGradient(
        width * 0.86,
        height * 0.22,
        4,
        width * 0.86,
        height * 0.22,
        height * 1.4,
      );
      skyGlow.addColorStop(0, theme.accentTelemetry);
      skyGlow.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = skyGlow;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();

      // Crisp stars on the celestial half of the banner
      for (let i = 0; i < HERO_STARS.length; i++) {
        const [sx, sy, radius, baseAlpha] = HERO_STARS[i]!;
        const twinkle = reducedMotion ? 1 : 0.82 + 0.18 * Math.sin(t * 1.6 + i * 1.7);
        ctx.fillStyle = i % 4 === 0 ? theme.accentTelemetry : theme.textPrimary;
        ctx.globalAlpha = baseAlpha * twinkle;
        ctx.beginPath();
        ctx.arc(sx * width, sy * height, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const groundY = Math.round(height - 28);
      const landerX = Math.round(width * 0.74);
      const hoverOffset = reducedMotion ? 0 : Math.sin(t * 1.4) * 1.8;
      const landerFeetY = Math.round(groundY - 26 + hoverOffset);

      // Earth hanging above the lunar horizon on the far right
      const earthX = Math.round(width * 0.9);
      const earthY = Math.round(height * 0.3);
      const earthDiameter = Math.max(30, Math.min(42, Math.round(height * 0.27)));
      drawPlanetDisc(ctx, theme, 'earth', earthX, earthY, earthDiameter);

      // Untouched wild lunar regolith and distant ridge (no artificial pads)
      drawLunarTerrain(ctx, theme, width, height, groundY, landerX, 15);

      // Soft elliptical amber light cast on the regolith beneath the braking engine.
      // Scaling a unit radial gradient ensures alpha fades smoothly to 0 along both axes.
      const plumeFlicker = reducedMotion ? 1 : 0.9 + 0.14 * Math.sin(t * 31) * Math.cos(t * 17);
      ctx.save();
      ctx.translate(landerX, groundY + 4);
      ctx.scale(58, 14);
      const regolithGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      regolithGlow.addColorStop(0, theme.accentAmber);
      regolithGlow.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.24 * plumeFlicker;
      ctx.fillStyle = regolithGlow;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();

      // Animated lunar vacuum regolith dust: low-skimming feathered wisps + ballistic grains
      // streaming outward along the surface from beneath the braking engine.
      const puffCount = 5;
      for (const side of [-1, 1] as const) {
        for (let i = 0; i < puffCount; i++) {
          const phase = ((reducedMotion ? 0.2 : t * 0.58) + i / puffCount + (side > 0 ? 0.11 : 0)) % 1;
          const dist = 10 + phase * 62;
          const lift = Math.sin(phase * Math.PI) * 5.5 + phase * 2.5;
          const rx = 14 + phase * 24;
          const ry = 3.5 + phase * 5;
          const envelope = Math.sin(phase * Math.PI);
          const alpha = envelope * (0.34 - phase * 0.14) * plumeFlicker;

          ctx.save();
          ctx.translate(landerX + side * dist, groundY - lift);
          ctx.scale(rx, ry);
          const dustGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
          dustGrad.addColorStop(0, phase < 0.35 ? theme.landerEnamelLight : theme.lunarRegolithLight);
          dustGrad.addColorStop(1, 'transparent');
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.fillStyle = dustGrad;
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        }

        // Fine ballistic regolith grains skimming outward in vacuum arcs
        const grainCount = 7;
        for (let j = 0; j < grainCount; j++) {
          const phase = ((reducedMotion ? 0.35 : t * 0.92) + j / grainCount + (side > 0 ? 0.27 : 0.05)) % 1;
          const speedScale = 0.72 + ((j * 37) % 10) * 0.06;
          const gx = landerX + side * (8 + phase * 76 * speedScale);
          const arcPeak = 4 + ((j * 19) % 7);
          const gy = groundY - Math.sin(phase * Math.PI) * arcPeak;
          const grainAlpha = Math.sin(phase * Math.PI) * 0.65 * plumeFlicker;
          const radius = 0.8 + (j % 3) * 0.35;

          ctx.save();
          ctx.globalAlpha = Math.max(0, grainAlpha);
          ctx.fillStyle = phase < 0.3 ? theme.accentAmber : theme.landerEnamelLight;
          ctx.beginPath();
          ctx.arc(gx, gy, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Luna-16 automatic lunar lander in powered braking descent
      const scale = Math.max(0.82, Math.min(1.06, height / 142));
      drawLanderSilhouette(ctx, theme, {
        x: landerX,
        y: landerFeetY,
        scale,
        plumeLength: 24 * plumeFlicker,
        exhaustPhase: t,
      });

      ctx.restore();
    };

    const tick = (nowMs: number) => {
      if (disposed) {
        return;
      }
      if (!document.hidden) {
        render(nowMs);
      }
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    render(performance.now());
    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [canvasLayout]);

  return (
    <canvas
      ref={canvasRef}
      className="home-hero-canvas"
      aria-hidden="true"
    />
  );
}
