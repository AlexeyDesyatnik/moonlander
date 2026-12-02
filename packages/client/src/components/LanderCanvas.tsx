import { useEffect, useRef, useState } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  type CraftConfig,
  type FlightState,
} from '@moonlander/shared';
import {
  drawLanderSilhouette,
  LANDER_HEIGHT_PX,
  prepareHiDpiCanvas,
  readCanvasTheme,
  useCanvasLayout,
  type CanvasTheme,
} from '../utils/canvas.js';
import { drawLunarTerrain } from '../utils/lunarTerrain.js';

interface LanderCanvasProps {
  readonly state: FlightState;
  readonly craft: CraftConfig;
  readonly ghostState?: FlightState | null;
  readonly primaryTag?: string;
  readonly ghostTag?: string;
}

// [xRatio, yRatio, radius, alpha, tintIndex]
const STARS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0.07, 0.09, 1.2, 0.72, 0],
  [0.14, 0.21, 0.9, 0.48, 1],
  [0.19, 0.12, 1.5, 0.85, 0],
  [0.25, 0.31, 1.0, 0.52, 2],
  [0.29, 0.07, 1.1, 0.64, 0],
  [0.34, 0.18, 1.4, 0.78, 1],
  [0.41, 0.11, 0.9, 0.45, 0],
  [0.47, 0.25, 1.1, 0.56, 2],
  [0.54, 0.08, 1.0, 0.5, 0],
  [0.59, 0.16, 1.6, 0.88, 0],
  [0.65, 0.06, 1.1, 0.62, 1],
  [0.71, 0.22, 1.4, 0.76, 0],
  [0.78, 0.11, 0.95, 0.52, 2],
  [0.84, 0.18, 1.3, 0.74, 0],
  [0.91, 0.09, 1.1, 0.6, 1],
  [0.94, 0.27, 1.0, 0.48, 0],
  [0.11, 0.41, 0.95, 0.44, 0],
  [0.22, 0.47, 1.1, 0.48, 2],
  [0.37, 0.38, 1.2, 0.52, 0],
  [0.62, 0.34, 1.05, 0.46, 1],
  [0.76, 0.39, 1.3, 0.56, 0],
  [0.87, 0.44, 0.95, 0.42, 0],
  [0.16, 0.58, 0.9, 0.36, 0],
  [0.83, 0.57, 1.0, 0.38, 1],
  [0.48, 0.52, 0.85, 0.32, 0],
  [0.69, 0.49, 0.9, 0.35, 0],
];

const LANDER_CALLOUT_Y_OFFSET = 27;
const LANDER_CALLOUT_X_OFFSET = 22;
const DUST_EFFECT_MAX_ALTITUDE_M = 135;
const IMPACT_EFFECT_DURATION_S = 1.0;

function drawGhostLander(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  centerX: number,
  feetY: number,
  ghostState: FlightState,
  craft: CraftConfig,
  tag: string,
) {
  const thrustRatio = craft.maxThrustN > 0 ? ghostState.actualThrustN / craft.maxThrustN : 0;
  const crashed = ghostState.outcome.kind === 'hard_crash';

  drawLanderSilhouette(ctx, theme, {
    x: centerX,
    y: feetY,
    ghost: true,
    crashed,
    plumeLength: thrustRatio > 0.001 ? thrustRatio * 74 : 0,
  });

  ctx.save();
  ctx.strokeStyle = theme.accentTelemetry;

  const tagX = centerX + 36;
  const tagY = feetY - LANDER_CALLOUT_Y_OFFSET;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(centerX + LANDER_CALLOUT_X_OFFSET, tagY);
  ctx.lineTo(tagX - 4, tagY);
  ctx.stroke();

  ctx.fillStyle = theme.accentTelemetry;
  ctx.font = `700 11px ${theme.fontMono}`;
  ctx.textAlign = 'left';
  ctx.fillText(crashed ? `${tag} (удар)` : tag, tagX, tagY - 2);
  ctx.font = `10px ${theme.fontMono}`;
  ctx.fillStyle = theme.textPrimary;
  ctx.fillText(
    `h ${ghostState.altitudeM.toFixed(1)} м · v ${ghostState.descentSpeedMs.toFixed(1)} м/с`,
    tagX,
    tagY + 11,
  );

  ctx.restore();
}

function drawEngineRegolithInteraction(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  centerX: number,
  groundY: number,
  altitudeM: number,
  thrustRatio: number,
  timeS: number,
  flicker: number,
) {
  if (thrustRatio <= 0.02 || altitudeM >= DUST_EFFECT_MAX_ALTITUDE_M) {
    return;
  }

  const proximity = Math.max(0, Math.min(1, 1 - altitudeM / DUST_EFFECT_MAX_ALTITUDE_M));
  const intensity = Math.pow(proximity, 0.85) * Math.min(1, 0.28 + thrustRatio * 0.82);
  if (intensity <= 0.02) {
    return;
  }

  // Smoothly feathered amber reflection on the untouched regolith directly beneath the nozzle
  const glowRx = 38 + intensity * 56;
  const glowRy = 8 + intensity * 12;
  ctx.save();
  ctx.translate(centerX, groundY + 3);
  ctx.scale(glowRx, glowRy);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, theme.accentAmber);
  glow.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.34 * intensity * flicker;
  ctx.fillStyle = glow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();

  // Radial vacuum dust wisps streaming laterally across the lunar surface
  const puffCount = 5;
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < puffCount; i++) {
      const phase = (timeS * (0.75 + intensity * 0.55) + i / puffCount + (side > 0 ? 0.13 : 0)) % 1;
      const dist = 10 + phase * (48 + intensity * 62);
      const lift = Math.sin(phase * Math.PI) * (4 + intensity * 7) + phase * 2;
      const rx = 14 + phase * (20 + intensity * 18);
      const ry = 3.5 + phase * (4.5 + intensity * 4.5);
      const alpha = Math.sin(phase * Math.PI) * (0.42 - phase * 0.16) * intensity * flicker;

      ctx.save();
      ctx.translate(centerX + side * dist, groundY - lift);
      ctx.scale(rx, ry);
      const dustGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      dustGrad.addColorStop(0, phase < 0.35 ? theme.landerEnamelLight : theme.lunarRegolithLight);
      dustGrad.addColorStop(1, 'transparent');
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = dustGrad;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }

    // Ballistic regolith grains flying in low parabolic vacuum arcs
    const grainCount = Math.max(4, Math.round(9 * intensity));
    for (let j = 0; j < grainCount; j++) {
      const phase = (timeS * 1.15 + j / grainCount + (side > 0 ? 0.29 : 0.07)) % 1;
      const speedScale = 0.7 + ((j * 37) % 10) * 0.06;
      const gx = centerX + side * (8 + phase * (58 + intensity * 60) * speedScale);
      const arcPeak = 4 + ((j * 17) % 8) * (0.6 + intensity * 0.7);
      const gy = groundY - Math.sin(phase * Math.PI) * arcPeak;
      const grainAlpha = Math.sin(phase * Math.PI) * 0.76 * intensity * flicker;
      const radius = 0.85 + (j % 3) * 0.35;

      ctx.save();
      ctx.globalAlpha = Math.max(0, grainAlpha);
      ctx.fillStyle = phase < 0.3 ? theme.accentAmber : theme.landerEnamelLight;
      ctx.beginPath();
      ctx.arc(gx, gy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawImpactEffects(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  centerX: number,
  groundY: number,
  outcomeKind: FlightState['outcome']['kind'],
  impactElapsedS: number,
) {
  const progress = Math.max(0, Math.min(1, impactElapsedS / IMPACT_EFFECT_DURATION_S));

  if (outcomeKind === 'hard_crash') {
    // Brief warm impact flash
    if (progress < 0.42) {
      const flashAlpha = (1 - progress / 0.42) * 0.48;
      ctx.save();
      ctx.translate(centerX, groundY - 4);
      ctx.scale(26 + progress * 80, 14 + progress * 30);
      const flash = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      flash.addColorStop(0, theme.statusDanger);
      flash.addColorStop(0.45, theme.accentAmber);
      flash.addColorStop(1, 'transparent');
      ctx.globalAlpha = flashAlpha;
      ctx.fillStyle = flash;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }

    // Expanding regolith debris burst + settled haze
    const spread = 16 + Math.pow(progress, 0.55) * 68;
    const burstAlpha = (1 - progress) * 0.42 + 0.1;
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(centerX + side * spread * 0.62, groundY - (1 - progress) * 8 - 2);
      ctx.scale(22 + progress * 24, 7 + (1 - progress) * 8);
      const plume = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      plume.addColorStop(0, theme.lunarRegolithLight);
      plume.addColorStop(1, 'transparent');
      ctx.globalAlpha = burstAlpha;
      ctx.fillStyle = plume;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }

    // Ballistic impact sparks & dust fragments
    if (progress < 0.92) {
      const fade = 1 - progress / 0.92;
      for (let i = 0; i < 14; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const speed = 28 + ((i * 23) % 58);
        const peakH = 12 + ((i * 19) % 34);
        const px = centerX + side * progress * speed * 1.45;
        const py = groundY - Math.sin(progress * Math.PI) * peakH;
        const r = 1 + (i % 3) * 0.45;
        ctx.save();
        ctx.globalAlpha = fade * 0.85;
        ctx.fillStyle = i % 3 === 0 ? theme.statusDanger : i % 3 === 1 ? theme.accentAmber : theme.landerEnamelLight;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (outcomeKind === 'soft_landing') {
    // Gentle settling dust puff around the pads
    if (progress < 0.85) {
      const fade = 1 - progress / 0.85;
      for (const side of [-1, 1] as const) {
        ctx.save();
        ctx.translate(centerX + side * (22 + progress * 34), groundY - 2);
        ctx.scale(22 + progress * 16, 5 + fade * 3);
        const puff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        puff.addColorStop(0, theme.lunarRegolithLight);
        puff.addColorStop(1, 'transparent');
        ctx.globalAlpha = fade * 0.24;
        ctx.fillStyle = puff;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
    }

    // Onboard HUD touchdown contact brackets (strictly telemetry overlay, not on the Moon)
    ctx.save();
    ctx.strokeStyle = theme.statusOk;
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = 1.4;
    const bracketHalfW = 36;
    const topY = groundY - LANDER_HEIGHT_PX - 4;
    const botY = groundY + 3;
    const arm = 7;

    // Left corner brackets
    ctx.beginPath();
    ctx.moveTo(centerX - bracketHalfW + arm, topY);
    ctx.lineTo(centerX - bracketHalfW, topY);
    ctx.lineTo(centerX - bracketHalfW, topY + arm);
    ctx.moveTo(centerX - bracketHalfW, botY - arm);
    ctx.lineTo(centerX - bracketHalfW, botY);
    ctx.lineTo(centerX - bracketHalfW + arm, botY);
    // Right corner brackets
    ctx.moveTo(centerX + bracketHalfW - arm, topY);
    ctx.lineTo(centerX + bracketHalfW, topY);
    ctx.lineTo(centerX + bracketHalfW, topY + arm);
    ctx.moveTo(centerX + bracketHalfW, botY - arm);
    ctx.lineTo(centerX + bracketHalfW, botY);
    ctx.lineTo(centerX + bracketHalfW - arm, botY);
    ctx.stroke();

    ctx.fillStyle = theme.statusOk;
    ctx.font = `700 10px ${theme.fontMono}`;
    ctx.textAlign = 'center';
    ctx.fillText('КОНТАКТ', centerX, topY - 6);
    ctx.restore();
  }
}

function drawOnboardVelocityVector(
  ctx: CanvasRenderingContext2D,
  theme: CanvasTheme,
  centerX: number,
  feetY: number,
  state: FlightState,
  craft: CraftConfig,
  width: number,
) {
  if (state.outcome.kind !== 'in_flight' || width < 260) {
    return;
  }

  const v = state.descentSpeedMs;
  const absV = Math.abs(v);
  if (absV < 0.25) {
    return;
  }

  const vectorColor =
    v < 0
      ? theme.accentTelemetry
      : v <= craft.softLandingMaxSpeedMs
        ? theme.statusOk
        : v <= craft.softLandingMaxSpeedMs * 2
          ? theme.accentAmber
          : theme.statusDanger;

  const anchorX = centerX + 44;
  const anchorY = feetY - 38;
  const dir = v >= 0 ? 1 : -1;
  const length = Math.max(12, Math.min(46, 10 + absV * 1.15));
  const tipY = anchorY + dir * length;

  ctx.save();
  ctx.strokeStyle = vectorColor;
  ctx.fillStyle = vectorColor;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';

  // Vector stem
  ctx.beginPath();
  ctx.moveTo(anchorX, anchorY);
  ctx.lineTo(anchorX, tipY);
  ctx.stroke();

  // Arrowhead
  ctx.beginPath();
  ctx.moveTo(anchorX, tipY + dir * 2);
  ctx.lineTo(anchorX - 4, tipY - dir * 4.5);
  ctx.lineTo(anchorX + 4, tipY - dir * 4.5);
  ctx.closePath();
  ctx.fill();

  // Compact onboard speed label right beside the vector (direction is shown by the vector itself)
  if (width >= 310) {
    ctx.font = `600 10px ${theme.fontMono}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${absV.toFixed(1)} м/с`, anchorX + 8, anchorY + dir * (length * 0.5) + 3);
  }
  ctx.restore();
}

export function LanderCanvas({
  state,
  craft,
  ghostState = null,
  primaryTag,
  ghostTag = 'Реально на Луне',
}: LanderCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasLayout = useCanvasLayout(canvasRef);
  const prevOutcomeKindRef = useRef<FlightState['outcome']['kind']>(state.outcome.kind);
  const impactStartMsRef = useRef<number | null>(null);
  const [impactTick, setImpactTick] = useState<number>(0);

  // Run a short (~1s) animation loop when transitioning into soft_landing or hard_crash
  useEffect(() => {
    const prevKind = prevOutcomeKindRef.current;
    const currKind = state.outcome.kind;
    prevOutcomeKindRef.current = currKind;

    if (currKind === 'in_flight') {
      impactStartMsRef.current = null;
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prevKind === 'in_flight' && (currKind === 'hard_crash' || currKind === 'soft_landing')) {
      if (reducedMotion) {
        impactStartMsRef.current = performance.now() - IMPACT_EFFECT_DURATION_S * 1000;
        return;
      }
      impactStartMsRef.current = performance.now();
      let rafId = 0;
      const step = (nowMs: number) => {
        setImpactTick(nowMs);
        if (
          impactStartMsRef.current !== null &&
          nowMs - impactStartMsRef.current < IMPACT_EFFECT_DURATION_S * 1000
        ) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [state.outcome.kind]);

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

    const theme = readCanvasTheme();
    const impactElapsedS =
      impactStartMsRef.current !== null
        ? Math.max(0, (performance.now() - impactStartMsRef.current) / 1000)
        : IMPACT_EFFECT_DURATION_S;

    // Brief subtle camera micro-shake on hard crash (first 260 ms)
    let shakeX = 0;
    let shakeY = 0;
    if (state.outcome.kind === 'hard_crash' && impactElapsedS < 0.26) {
      const decay = 1 - impactElapsedS / 0.26;
      shakeX = Math.sin(impactElapsedS * 95) * 4.2 * decay;
      shakeY = Math.cos(impactElapsedS * 78) * 3.0 * decay;
    }

    ctx.fillStyle = theme.bgVoid;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    if (shakeX !== 0 || shakeY !== 0) {
      ctx.translate(shakeX, shakeY);
    }

    // Subtle upper-sky orbital atmosphere tint
    ctx.save();
    const skyGlow = ctx.createRadialGradient(width * 0.5, -24, 10, width * 0.5, -24, height * 0.85);
    skyGlow.addColorStop(0, theme.accentTelemetry);
    skyGlow.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.065;
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // Varied starfield
    for (const [sx, sy, radius, alpha, tint] of STARS) {
      ctx.fillStyle =
        tint === 0 ? theme.textPrimary : tint === 1 ? theme.accentTelemetry : theme.textMuted;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sx * width, sy * height, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const groundY = height - 64;
    const centerX = width / 2;
    drawLunarTerrain(ctx, theme, width, height, groundY, centerX, 12);

    const topMargin = LANDER_HEIGHT_PX + 8;
    const usableHeight = groundY - topMargin;
    const ceilingM = state.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER;
    const maxObservedAlt = Math.max(state.altitudeM, ghostState ? ghostState.altitudeM : 0);
    const viewMaxAltitudeM = Math.max(
      state.initialAltitudeM * 1.15,
      Math.min(ceilingM, maxObservedAlt * 1.1),
    );

    const altitudeToY = (altM: number): number => {
      const clamped = Math.max(0, Math.min(viewMaxAltitudeM, altM));
      return groundY - (clamped / viewMaxAltitudeM) * usableHeight;
    };

    // Altitude grid lines
    ctx.save();
    ctx.strokeStyle = theme.borderHairline;
    ctx.fillStyle = theme.textMuted;
    ctx.font = `11px ${theme.fontMono}`;
    ctx.textAlign = 'left';
    const gridSteps = 5;
    for (let i = 1; i <= gridSteps; i++) {
      const alt = (viewMaxAltitudeM / gridSteps) * i;
      const y = altitudeToY(alt);
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(48, y);
      ctx.lineTo(width - 12, y);
      ctx.stroke();

      ctx.globalAlpha = 0.9;
      ctx.fillText(`${Math.round(alt)} м`, 8, y + 4);
    }
    ctx.restore();

    const feetY = altitudeToY(state.altitudeM);

    // Optional ghost lander (true lunar position) rendered behind/alongside Earth's delayed view
    if (ghostState) {
      const ghostFeetY = altitudeToY(ghostState.altitudeM);
      drawGhostLander(ctx, theme, centerX, ghostFeetY, ghostState, craft, ghostTag);

      // Vertical gap indicator between Earth's delayed position and true lunar position
      const deltaH = ghostState.altitudeM - state.altitudeM;
      if (Math.abs(ghostFeetY - feetY) >= 8) {
        ctx.save();
        ctx.strokeStyle = theme.accentAmber;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(centerX - 42, feetY);
        ctx.lineTo(centerX - 42, ghostFeetY);
        ctx.stroke();

        const midY = (feetY + ghostFeetY) / 2;
        ctx.fillStyle = theme.accentAmber;
        ctx.font = `700 11px ${theme.fontMono}`;
        ctx.textAlign = 'right';
        ctx.fillText(`Δh ${deltaH >= 0 ? '+' : ''}${deltaH.toFixed(1)} м`, centerX - 48, midY + 3);
        ctx.restore();
      }
    }

    const thrustRatio = craft.maxThrustN > 0 ? state.actualThrustN / craft.maxThrustN : 0;
    const flicker = 0.92 + 0.16 * Math.abs(Math.sin(state.timeS * 47));
    const crashed = state.outcome.kind === 'hard_crash';

    // Reactive lunar regolith dust and warm engine glow near untouched surface
    if (!crashed) {
      drawEngineRegolithInteraction(
        ctx,
        theme,
        centerX,
        groundY,
        state.altitudeM,
        thrustRatio,
        state.timeS,
        flicker,
      );
    }

    // Touchdown & hard-crash effects
    if (state.outcome.kind === 'hard_crash' || state.outcome.kind === 'soft_landing') {
      drawImpactEffects(ctx, theme, centerX, groundY, state.outcome.kind, impactElapsedS);
    }

    // Clamp visible plume length so exhaust impinges on the lunar surface instead of penetrating it
    const nozzleExitScreenY = feetY - 8;
    const rawPlumeLength = thrustRatio > 0.001 ? thrustRatio * 74 * flicker : 0;
    const clampedPlumeLength = Math.min(rawPlumeLength, Math.max(0, groundY - nozzleExitScreenY + 2));

    drawLanderSilhouette(ctx, theme, {
      x: centerX,
      y: feetY,
      crashed,
      plumeLength: clampedPlumeLength,
      exhaustPhase: state.timeS,
    });

    // Onboard vertical velocity vector next to lander (hidden during ghost comparison to avoid label overlap)
    if (!ghostState) {
      drawOnboardVelocityVector(ctx, theme, centerX, feetY, state, craft, width);
    }

    // Primary lander callout tag when comparing against ghost
    if (ghostState && primaryTag) {
      const tagX = centerX - 36;
      const tagY = feetY - LANDER_CALLOUT_Y_OFFSET;
      ctx.strokeStyle = theme.accentAmber;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(centerX - LANDER_CALLOUT_X_OFFSET, tagY);
      ctx.lineTo(tagX + 4, tagY);
      ctx.stroke();

      ctx.fillStyle = theme.accentAmber;
      ctx.font = `700 11px ${theme.fontMono}`;
      ctx.textAlign = 'right';
      ctx.fillText(primaryTag, tagX, tagY - 2);
      ctx.font = `10px ${theme.fontMono}`;
      ctx.fillStyle = theme.textPrimary;
      ctx.fillText(
        `h ${state.altitudeM.toFixed(1)} м · v ${state.descentSpeedMs.toFixed(1)} м/с`,
        tagX,
        tagY + 11,
      );
    }

    // Ground label
    ctx.fillStyle = theme.textPrimary;
    ctx.font = `11px ${theme.fontMono}`;
    ctx.textAlign = 'left';
    ctx.fillText('0 м — поверхность Луны', 8, groundY + 16);

    ctx.restore();
    ctx.restore();
  }, [state, craft, ghostState, primaryTag, ghostTag, canvasLayout, impactTick]);

  return (
    <canvas
      ref={canvasRef}
      className="scene-canvas"
      role="img"
      aria-label="Анимация спуска посадочного модуля над поверхностью Луны"
    />
  );
}
