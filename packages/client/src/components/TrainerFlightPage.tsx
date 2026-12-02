import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  MAX_FLIGHT_TIME_S,
  SIMULATION_DT_S,
  TRAINER_SKIP_AFTER_ATTEMPTS,
  canSkipTrainer,
  createInitialFlightState,
  isStageUnlocked,
  stepFlight,
  type CraftConfig,
  type FlightOutcome,
  type FlightState,
  type InitialConditions,
  type League,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';
import { CraftPassportCard } from './CraftPassportCard.js';
import { LanderCanvas } from './LanderCanvas.js';
import { LeagueTopbarSwitch } from './LeagueSwitcher.js';
import {
  KeyboardControlsCard,
  ManualThrottleBox,
  describeDescentSpeed,
  useManualThrottleShortcuts,
} from './ManualFlightControls.js';
import { MissionStageBar } from './MissionStageBar.js';
import { TelemetryCharts, type TelemetryPoint } from './TelemetryCharts.js';

interface TrainerFlightPageProps {
  readonly craft: CraftConfig;
  readonly initialConditions: InitialConditions;
  readonly progression: MissionProgression;
  readonly onSelectLeague: (league: League) => void;
  readonly onSelectStage: (stage: MissionStage) => void;
  readonly onAttemptCompleted: (outcome: FlightOutcome) => void;
  readonly onSkipTrainer: () => void;
  readonly onExitToHome: () => void;
  readonly modeLabel?: string;
  readonly syncStatusNode?: ReactNode;
}

function toTelemetryPoint(state: FlightState): TelemetryPoint {
  return {
    timeS: state.timeS,
    altitudeM: state.altitudeM,
    descentSpeedMs: state.descentSpeedMs,
    thrustN: state.actualThrustN,
  };
}

export function TrainerFlightPage({
  craft,
  initialConditions,
  progression,
  onSelectLeague,
  onSelectStage,
  onAttemptCompleted,
  onSkipTrainer,
  onExitToHome,
  modeLabel = 'Свободный полёт',
  syncStatusNode = null,
}: TrainerFlightPageProps) {
  const [flightState, setFlightState] = useState<FlightState>(() =>
    createInitialFlightState(craft, initialConditions),
  );
  const [history, setHistory] = useState<readonly TelemetryPoint[]>(() => [
    toTelemetryPoint(createInitialFlightState(craft, initialConditions)),
  ]);
  const [commandedThrottle, setCommandedThrottle] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [attemptNumber, setAttemptNumber] = useState<number>(
    () => progression.trainerAttempts + 1,
  );

  const stateRef = useRef<FlightState>(flightState);
  const inFlightRef = useRef<boolean>(true);
  const throttleRef = useRef<number>(commandedThrottle);
  const pausedRef = useRef<boolean>(isPaused);
  const attemptRecordedRef = useRef<boolean>(false);

  useEffect(() => {
    throttleRef.current = commandedThrottle;
  }, [commandedThrottle]);

  useEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    inFlightRef.current = flightState.outcome.kind === 'in_flight';
    if (flightState.outcome.kind !== 'in_flight' && !attemptRecordedRef.current) {
      attemptRecordedRef.current = true;
      onAttemptCompleted(flightState.outcome);
    }
  }, [flightState.outcome, onAttemptCompleted]);

  const handleRestart = useCallback(() => {
    const fresh = createInitialFlightState(craft, initialConditions);
    stateRef.current = fresh;
    inFlightRef.current = true;
    throttleRef.current = 0;
    pausedRef.current = false;
    attemptRecordedRef.current = false;
    setFlightState(fresh);
    setHistory([toTelemetryPoint(fresh)]);
    setCommandedThrottle(0);
    setIsPaused(false);
    setAttemptNumber((n) => n + 1);
  }, [craft, initialConditions]);

  // Fixed-step real-time simulation loop (0.1 s step)
  useEffect(() => {
    let rafId = 0;
    let lastTimestampMs: number | null = null;
    let accumulatorS = 0;

    const tick = (timestampMs: number) => {
      if (lastTimestampMs === null) {
        lastTimestampMs = timestampMs;
      }
      const deltaS = Math.min(0.25, Math.max(0, (timestampMs - lastTimestampMs) / 1000));
      lastTimestampMs = timestampMs;

      if (!pausedRef.current && stateRef.current.outcome.kind === 'in_flight') {
        accumulatorS += deltaS;
        const newPoints: TelemetryPoint[] = [];

        while (
          accumulatorS >= SIMULATION_DT_S &&
          stateRef.current.outcome.kind === 'in_flight'
        ) {
          const next = stepFlight(stateRef.current, craft, throttleRef.current);
          stateRef.current = next;
          newPoints.push(toTelemetryPoint(next));
          accumulatorS -= SIMULATION_DT_S;
        }

        if (newPoints.length > 0) {
          inFlightRef.current = stateRef.current.outcome.kind === 'in_flight';
          setFlightState(stateRef.current);
          setHistory((prev) => [...prev, ...newPoints]);
        }
      } else {
        accumulatorS = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [craft]);

  const handleTogglePause = useCallback(() => {
    setIsPaused((p) => !p);
  }, []);

  useManualThrottleShortcuts(inFlightRef, setCommandedThrottle, handleRestart, handleTogglePause);

  const fuelPercent = craft.initialFuelKg > 0 ? (flightState.fuelKg / craft.initialFuelKg) * 100 : 0;
  const reservePercent =
    craft.initialFuelKg > 0 ? (craft.returnReserveFuelKg / craft.initialFuelKg) * 100 : 0;
  const isFinished = flightState.outcome.kind !== 'in_flight';
  const earthControlUnlocked = isStageUnlocked(progression, 'earth_control');
  const skipAvailable = canSkipTrainer(progression);
  const { speedClass, speedDirectionSymbol, speedDirectionLabel } = describeDescentSpeed(
    flightState.descentSpeedMs,
    craft,
  );

  const renderFailureActions = () => (
    <div className="outcome-actions">
      <button type="button" className="btn btn--primary btn--small" onClick={handleRestart}>
        Новая попытка (R)
      </button>
      {skipAvailable && (
        <button type="button" className="btn btn--amber btn--small" onClick={onSkipTrainer}>
          Пропустить к «Управлению с Земли» →
        </button>
      )}
      {earthControlUnlocked && (
        <button
          type="button"
          className="btn btn--secondary btn--small"
          onClick={() => onSelectStage('earth_control')}
        >
          К «Управлению с Земли» →
        </button>
      )}
    </div>
  );

  return (
    <div className="flight-shell flight-shell--trainer">
      <h1 className="sr-only">Тренажёр — Moonlander</h1>
      <header className="topbar">
        <div className="topbar-left">
          <span className="topbar-title">Moonlander</span>
          <span className="badge badge--cyan">{modeLabel}</span>
          {syncStatusNode}
          <LeagueTopbarSwitch selectedLeague={craft.league} onSelectLeague={onSelectLeague} />
          <span className="badge">Попытка #{attemptNumber}</span>
        </div>
        <MissionStageBar
          progression={progression}
          onSelectStage={onSelectStage}
          onSkipTrainer={onSkipTrainer}
        />
        <div className="topbar-actions">
          {!isFinished && (
            <button
              type="button"
              className="btn btn--secondary btn--small"
              onClick={() => setIsPaused((p) => !p)}
            >
              {isPaused ? 'Продолжить' : 'Пауза'}
            </button>
          )}
          <button
            type="button"
            className="btn btn--secondary btn--small"
            onClick={handleRestart}
          >
            Новая попытка
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--small"
            onClick={onExitToHome}
          >
            На главную
          </button>
        </div>
      </header>

      <main className="flight-grid">
        <div className="left-column">
          <KeyboardControlsCard />
          <CraftPassportCard craft={craft} currentFuelKg={flightState.fuelKg} />
        </div>

        <section
          className="panel panel--grow center-column"
          aria-label="Сцена спуска и ручное управление"
        >
          <div className="scene-wrapper">
            <LanderCanvas state={flightState} craft={craft} />

            {flightState.outcome.kind === 'soft_landing' && (
              <section className="outcome-overlay outcome-overlay--soft" role="status">
                <div>
                  <h2 className="outcome-title">Мягкая посадка! Этап «Управление с Земли» открыт</h2>
                  <p className="outcome-details">
                    Касание: <strong>{flightState.outcome.touchdownSpeedMs.toFixed(2)} м/с</strong>{' '}
                    (≤ {craft.softLandingMaxSpeedMs} м/с) · Топливо:{' '}
                    <strong>{flightState.outcome.remainingFuelKg.toFixed(1)} кг</strong> (
                    {flightState.outcome.returnReserveMet
                      ? 'Резерв возврата сохранён'
                      : `ниже резерва ${craft.returnReserveFuelKg} кг`}
                    ) · <strong>{flightState.timeS.toFixed(1)} с</strong>
                  </p>
                </div>
                <div className="outcome-actions">
                  <button
                    type="button"
                    className="btn btn--secondary btn--small"
                    onClick={handleRestart}
                  >
                    Новая попытка (R)
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary btn--small"
                    onClick={() => onSelectStage('earth_control')}
                  >
                    Перейти к «Управлению с Земли» →
                  </button>
                </div>
              </section>
            )}

            {flightState.outcome.kind === 'hard_crash' && (
              <section className="outcome-overlay outcome-overlay--crash" role="status">
                <div>
                  <h2 className="outcome-title">Жёсткий удар о поверхность Луны</h2>
                  <p className="outcome-details">
                    Скорость спуска:{' '}
                    <strong>{flightState.outcome.touchdownSpeedMs.toFixed(2)} м/с</strong> (порог ≤{' '}
                    {flightState.outcome.maxAllowedSpeedMs} м/с)
                    {flightState.outcome.fuelExhausted ? ' · Топливо выработано в полёте.' : ''}
                    {!earthControlUnlocked && !skipAvailable
                      ? ` · Попыток: ${progression.trainerAttempts} из ${TRAINER_SKIP_AFTER_ATTEMPTS} до кнопки пропуска.`
                      : ''}
                  </p>
                </div>
                {renderFailureActions()}
              </section>
            )}

            {flightState.outcome.kind === 'out_of_bounds' && (
              <section className="outcome-overlay outcome-overlay--oob" role="status">
                <div>
                  <h2 className="outcome-title">Уход с траектории</h2>
                  <p className="outcome-details">
                    {flightState.outcome.reason === 'altitude_ceiling'
                      ? `Превышен потолок высоты (${flightState.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER} м).`
                      : `Превышен лимит времени манёвра (${MAX_FLIGHT_TIME_S} с).`}
                    {!earthControlUnlocked && !skipAvailable
                      ? ` Попыток: ${progression.trainerAttempts} из ${TRAINER_SKIP_AFTER_ATTEMPTS} до кнопки пропуска.`
                      : ''}
                  </p>
                </div>
                {renderFailureActions()}
              </section>
            )}
          </div>

          <div className="instruments-strip">
            <div className="metric-card">
              <div className="metric-label">Высота</div>
              <div className="metric-value">{flightState.altitudeM.toFixed(1)} м</div>
              <div className="metric-sub tabular-nums">Время: {flightState.timeS.toFixed(1)} с</div>
            </div>

            <div
              className={`metric-card ${
                speedClass === 'metric-value--danger'
                  ? 'metric-card--danger'
                  : speedClass === 'metric-value--ok'
                    ? 'metric-card--ok'
                    : ''
              }`}
            >
              <div className="metric-label">Скорость спуска</div>
              <div className={`metric-value ${speedClass}`}>
                {flightState.descentSpeedMs.toFixed(1)} м/с
                <span className="trainer-speed-direction" role="img" aria-label={speedDirectionLabel}>
                  {speedDirectionSymbol}
                </span>
              </div>
              <div className="metric-sub tabular-nums">При касании ≤ {craft.softLandingMaxSpeedMs} м/с</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Топливо</div>
              <div className="metric-value">{flightState.fuelKg.toFixed(1)} кг</div>
              <div className="fuel-bar-track" aria-hidden="true">
                <div
                  className={`fuel-bar-fill ${
                    flightState.fuelKg < craft.returnReserveFuelKg ? 'fuel-bar-fill--low' : ''
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, fuelPercent))}%` }}
                />
                <div
                  className="fuel-reserve-marker"
                  style={{ left: `${Math.max(0, Math.min(100, reservePercent))}%` }}
                  title={`Резерв возврата: ${craft.returnReserveFuelKg} кг`}
                />
              </div>
              <div
                className={`metric-sub tabular-nums ${
                  flightState.fuelKg >= craft.returnReserveFuelKg
                    ? 'fuel-reserve-sub--ok'
                    : 'fuel-reserve-sub--warn'
                }`}
              >
                {flightState.fuelKg >= craft.returnReserveFuelKg
                  ? `Резерв ${craft.returnReserveFuelKg} кг сохранён`
                  : `Ниже резерва ${craft.returnReserveFuelKg} кг`}
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Фактическая тяга</div>
              <div className="metric-value">{flightState.actualThrustN.toFixed(0)} Н</div>
              <div className="metric-sub tabular-nums">
                {flightState.fuelKg <= 0 && !isFinished ? (
                  'Топливо на исходе'
                ) : craft.maxThrustRateNPerS !== null || craft.minThrottlePercent > 0 ? (
                  <>
                    {flightState.throttlePercent.toFixed(0)}% от F<sub>max</sub> · цель{' '}
                    {commandedThrottle}%
                  </>
                ) : (
                  <>
                    {flightState.throttlePercent.toFixed(0)}% от F<sub>max</sub>
                  </>
                )}
              </div>
            </div>
          </div>

          <ManualThrottleBox
            sliderId="throttle-slider"
            label={
              craft.maxThrustRateNPerS !== null
                ? `Целевая тяга (набор/сброс ±${craft.maxThrustRateNPerS} Н/с, мин. порог ${craft.minThrottlePercent}%)`
                : 'Целевая тяга двигателя (мгновенный отклик 0–100%)'
            }
            value={commandedThrottle}
            actualPercent={flightState.throttlePercent}
            minThrottlePercent={craft.minThrottlePercent}
            disabled={isFinished}
            onChange={setCommandedThrottle}
          />
        </section>

        <div className="right-column">
          <TelemetryCharts
            history={history}
            craft={craft}
            initialAltitudeM={flightState.initialAltitudeM}
          />
        </div>
      </main>
    </div>
  );
}
