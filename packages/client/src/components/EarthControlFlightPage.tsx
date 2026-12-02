import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  EARTH_MOON_DISTANCE_KM,
  MAX_FLIGHT_TIME_S,
  ONE_WAY_LIGHT_DELAY_S,
  ROUND_TRIP_LIGHT_DELAY_S,
  SIMULATION_DT_S,
  createEarthControlFlight,
  isStageUnlocked,
  stepEarthControlFlight,
  type CraftConfig,
  type EarthControlFlightState,
  type FlightOutcome,
  type InitialConditions,
  type League,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';
import { CraftPassportCard } from './CraftPassportCard.js';
import { EarthMoonLink } from './EarthMoonLink.js';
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

interface EarthControlFlightPageProps {
  readonly craft: CraftConfig;
  readonly initialConditions: InitialConditions;
  readonly progression: MissionProgression;
  readonly onSelectLeague: (league: League) => void;
  readonly onSelectStage: (stage: MissionStage) => void;
  readonly onAttemptCompleted: (outcome: FlightOutcome) => void;
  readonly onExitToHome: () => void;
  readonly modeLabel?: string;
  readonly syncStatusNode?: ReactNode;
}

function findFirstTrueEndIndex(earthFlight: EarthControlFlightState): number {
  const idx = earthFlight.history.findIndex(
    (sample) => sample.trueState.outcome.kind !== 'in_flight',
  );
  return idx >= 0 ? idx : Math.max(0, earthFlight.history.length - 1);
}

export function EarthControlFlightPage({
  craft,
  initialConditions,
  progression,
  onSelectLeague,
  onSelectStage,
  onAttemptCompleted,
  onExitToHome,
  modeLabel = 'Свободный полёт',
  syncStatusNode = null,
}: EarthControlFlightPageProps) {
  const [earthFlight, setEarthFlight] = useState<EarthControlFlightState>(() =>
    createEarthControlFlight(craft, initialConditions),
  );
  const [commandedThrottle, setCommandedThrottle] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [attemptNumber, setAttemptNumber] = useState<number>(
    () => progression.earthControlAttempts + 1,
  );

  // Post-flight ghost comparison state
  const [showComparison, setShowComparison] = useState<boolean>(false);
  const [replayIndex, setReplayIndex] = useState<number>(0);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);

  const earthFlightRef = useRef<EarthControlFlightState>(earthFlight);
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
    inFlightRef.current = earthFlight.status === 'in_flight';
    if (earthFlight.status === 'finished' && !attemptRecordedRef.current) {
      attemptRecordedRef.current = true;
      onAttemptCompleted(earthFlight.trueState.outcome);
    }
  }, [earthFlight.status, earthFlight.trueState.outcome, onAttemptCompleted]);

  const handleRestart = useCallback(() => {
    const fresh = createEarthControlFlight(craft, initialConditions);
    earthFlightRef.current = fresh;
    inFlightRef.current = true;
    throttleRef.current = 0;
    pausedRef.current = false;
    attemptRecordedRef.current = false;
    setEarthFlight(fresh);
    setCommandedThrottle(0);
    setIsPaused(false);
    setShowComparison(false);
    setReplayIndex(0);
    setIsReplaying(false);
    setAttemptNumber((n) => n + 1);
  }, [craft, initialConditions]);

  const handleToggleComparison = useCallback(() => {
    setShowComparison((prev) => {
      const next = !prev;
      if (next) {
        setReplayIndex(findFirstTrueEndIndex(earthFlightRef.current));
        setIsReplaying(false);
      } else {
        setIsReplaying(false);
      }
      return next;
    });
  }, []);

  // Fixed-step real-time Earth Control simulation loop (0.1 s step)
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

      if (!pausedRef.current && earthFlightRef.current.status === 'in_flight') {
        accumulatorS += deltaS;
        let stepped = false;

        while (accumulatorS >= SIMULATION_DT_S && earthFlightRef.current.status === 'in_flight') {
          earthFlightRef.current = stepEarthControlFlight(
            earthFlightRef.current,
            craft,
            throttleRef.current,
          );
          accumulatorS -= SIMULATION_DT_S;
          stepped = true;
        }

        if (stepped) {
          inFlightRef.current = earthFlightRef.current.status === 'in_flight';
          setEarthFlight(earthFlightRef.current);
        }
      } else {
        accumulatorS = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [craft]);

  // Post-flight ghost comparison replay playback (1x real time)
  useEffect(() => {
    if (!showComparison || !isReplaying) {
      return;
    }
    const maxIndex = Math.max(0, earthFlight.history.length - 1);
    const intervalId = window.setInterval(() => {
      setReplayIndex((idx) => {
        if (idx >= maxIndex) {
          setIsReplaying(false);
          return maxIndex;
        }
        return idx + 1;
      });
    }, SIMULATION_DT_S * 1000);

    return () => window.clearInterval(intervalId);
  }, [showComparison, isReplaying, earthFlight.history.length]);

  const handleTogglePause = useCallback(() => {
    setIsPaused((p) => !p);
  }, []);

  useManualThrottleShortcuts(inFlightRef, setCommandedThrottle, handleRestart, handleTogglePause);

  const isFinished = earthFlight.status === 'finished';
  const autopilotUnlocked = isStageUnlocked(progression, 'autopilot');
  const maxHistoryIndex = Math.max(0, earthFlight.history.length - 1);
  const clampedReplayIndex = Math.max(0, Math.min(maxHistoryIndex, replayIndex));
  const activeComparisonSample =
    isFinished && showComparison ? earthFlight.history[clampedReplayIndex]! : null;

  // During flight, instruments strictly display ONLY Earth's delayed telemetry!
  const displayedState = activeComparisonSample
    ? activeComparisonSample.earthObservedState
    : earthFlight.earthObservedState;
  const displayedGhostState = activeComparisonSample ? activeComparisonSample.trueState : null;
  const displayedClockS = activeComparisonSample
    ? activeComparisonSample.earthTimeS
    : earthFlight.earthTimeS;

  const earthChartHistory = useMemo<readonly TelemetryPoint[]>(
    () =>
      earthFlight.history.map((sample) => ({
        timeS: sample.earthTimeS,
        altitudeM: sample.earthObservedState.altitudeM,
        descentSpeedMs: sample.earthObservedState.descentSpeedMs,
        thrustN: sample.earthObservedState.actualThrustN,
      })),
    [earthFlight.history],
  );

  const trueChartHistory = useMemo<readonly TelemetryPoint[] | null>(() => {
    if (!isFinished || !showComparison) {
      return null;
    }
    return earthFlight.history.map((sample) => ({
      timeS: sample.earthTimeS,
      altitudeM: sample.trueState.altitudeM,
      descentSpeedMs: sample.trueState.descentSpeedMs,
      thrustN: sample.trueState.actualThrustN,
    }));
  }, [isFinished, showComparison, earthFlight.history]);

  const fuelPercent = craft.initialFuelKg > 0 ? (displayedState.fuelKg / craft.initialFuelKg) * 100 : 0;
  const reservePercent =
    craft.initialFuelKg > 0 ? (craft.returnReserveFuelKg / craft.initialFuelKg) * 100 : 0;
  const { speedClass, speedDirectionSymbol, speedDirectionLabel } = describeDescentSpeed(
    displayedState.descentSpeedMs,
    craft,
  );
  const oneWayDelayText = ONE_WAY_LIGHT_DELAY_S.toFixed(1).replace('.', ',');
  const roundTripDelayText = ROUND_TRIP_LIGHT_DELAY_S.toFixed(1).replace('.', ',');

  const finalOutcome = earthFlight.earthObservedState.outcome;

  const renderOutcomeActions = (emphasizeGhost: boolean) => (
    <div className="outcome-actions">
      <button
        type="button"
        className={`btn btn--small ${emphasizeGhost ? 'btn--amber' : 'btn--secondary'}`}
        onClick={handleToggleComparison}
      >
        Включить «призрак» сравнения
      </button>
      <button type="button" className="btn btn--secondary btn--small" onClick={handleRestart}>
        Новая попытка (R)
      </button>
      {autopilotUnlocked && (
        <button
          type="button"
          className="btn btn--primary btn--small"
          onClick={() => onSelectStage('autopilot')}
        >
          К «Автопилоту» →
        </button>
      )}
    </div>
  );

  return (
    <div className="flight-shell flight-shell--trainer">
      <h1 className="sr-only">Управление с Земли — Moonlander</h1>
      <header className="topbar">
        <div className="topbar-left">
          <span className="topbar-title">Moonlander</span>
          <span className="badge badge--cyan">{modeLabel}</span>
          {syncStatusNode}
          <LeagueTopbarSwitch selectedLeague={craft.league} onSelectLeague={onSelectLeague} />
          <span className="badge">Попытка #{attemptNumber}</span>
        </div>
        <MissionStageBar progression={progression} onSelectStage={onSelectStage} />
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
          {isFinished ? (
            <section className="panel light-speed-card" aria-label="Физический вывод о скорости света">
              <h2 className="panel-title">Почему нужен бортовой автопилот?</h2>
              <p className="light-speed-text">
                Расстояние до Луны — <strong>{EARTH_MOON_DISTANCE_KM.toLocaleString('ru-RU')} км</strong>.
                Даже со скоростью света (~300 000 км/с) телеметрия идёт до Земли{' '}
                <strong>~{oneWayDelayText} с</strong>, а команда тяги обратно — ещё{' '}
                <strong>~{oneWayDelayText} с</strong>.
              </p>
              <p className="light-speed-text">
                За суммарные <strong>~{roundTripDelayText} с</strong> посадочный модуль успевает
                сильно изменить высоту и скорость спуска. Чтобы садиться точно и экономно, решения
                должен принимать <strong>автопилот</strong> прямо на борту без задержки сигнала.
              </p>
              {progression.earthControlAttempts <= 1 && (
                <p className="light-speed-hint">
                  Рекомендуем сделать 1–2 попытки или включить «призрак» сравнения — либо сразу
                  перейти к этапу «Автопилот».
                </p>
              )}
              {autopilotUnlocked && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => onSelectStage('autopilot')}
                >
                  Перейти к этапу «Автопилот» →
                </button>
              )}
            </section>
          ) : (
            <KeyboardControlsCard
              title={`Управление с Земли (задержка ~${roundTripDelayText} с)`}
              note={`Приборы показывают состояние модуля с опозданием ${oneWayDelayText} с, а команда тяги доходит до двигателя ещё через ${oneWayDelayText} с.`}
            />
          )}

          <CraftPassportCard craft={craft} currentFuelKg={displayedState.fuelKg} />
        </div>

        <section
          className="panel panel--grow center-column"
          aria-label="Сцена спуска с задержкой скорости света"
        >
          <EarthMoonLink
            earthTimeS={displayedClockS}
            oneWayDelayS={earthFlight.oneWayDelayS}
            commandQueue={earthFlight.commandQueue}
            telemetryQueue={earthFlight.telemetryQueue}
            isPaused={isPaused}
            isFinished={isFinished}
            isComparisonMode={Boolean(activeComparisonSample)}
          />

          <div className="scene-wrapper">
            <LanderCanvas
              state={displayedState}
              craft={craft}
              ghostState={displayedGhostState}
              primaryTag={`Показания Земли (−${oneWayDelayText} с)`}
              ghostTag="Реально на Луне"
            />

            {!isFinished && (
              <div className="delay-live-pill" aria-live="polite">
                Телеметрия Земли · задержка −{oneWayDelayText} с
              </div>
            )}

            {isFinished && !showComparison && finalOutcome.kind === 'soft_landing' && (
              <section className="outcome-overlay outcome-overlay--soft" role="status">
                <div>
                  <h2 className="outcome-title">Мягкая посадка с задержкой {roundTripDelayText} с!</h2>
                  <p className="outcome-details">
                    Касание: <strong>{finalOutcome.touchdownSpeedMs.toFixed(2)} м/с</strong> ·
                    Топливо: <strong>{finalOutcome.remainingFuelKg.toFixed(1)} кг</strong> ·
                    Посадка на Луне: <strong>{earthFlight.trueState.timeS.toFixed(1)} с</strong>{' '}
                    (сигнал на Земле: {earthFlight.earthTimeS.toFixed(1)} с)
                  </p>
                </div>
                {renderOutcomeActions(false)}
              </section>
            )}

            {isFinished && !showComparison && finalOutcome.kind === 'hard_crash' && (
              <section className="outcome-overlay outcome-overlay--crash" role="status">
                <div>
                  <h2 className="outcome-title">Жёсткий удар</h2>
                  <p className="outcome-details">
                    Скорость спуска: <strong>{finalOutcome.touchdownSpeedMs.toFixed(2)} м/с</strong>{' '}
                    (порог ≤ {finalOutcome.maxAllowedSpeedMs} м/с) · Удар на Луне:{' '}
                    <strong>{earthFlight.trueState.timeS.toFixed(1)} с</strong> (Земля узнала в{' '}
                    {earthFlight.earthTimeS.toFixed(1)} с)
                  </p>
                </div>
                {renderOutcomeActions(true)}
              </section>
            )}

            {isFinished && !showComparison && finalOutcome.kind === 'out_of_bounds' && (
              <section className="outcome-overlay outcome-overlay--oob" role="status">
                <div>
                  <h2 className="outcome-title">Уход с траектории</h2>
                  <p className="outcome-details">
                    {finalOutcome.reason === 'altitude_ceiling'
                      ? `Превышен потолок высоты (${earthFlight.trueState.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER} м).`
                      : `Превышен лимит времени манёвра (${MAX_FLIGHT_TIME_S} с).`}
                  </p>
                </div>
                {renderOutcomeActions(true)}
              </section>
            )}
          </div>

          <div className="instruments-strip">
            <div className="metric-card">
              <div className="metric-label">Высота (Земля)</div>
              <div className="metric-value">{displayedState.altitudeM.toFixed(1)} м</div>
              {displayedGhostState ? (
                <div className="metric-sub metric-sub--ghost tabular-nums">
                  Реально: {displayedGhostState.altitudeM.toFixed(1)} м (Δ{' '}
                  {(displayedGhostState.altitudeM - displayedState.altitudeM).toFixed(1)})
                </div>
              ) : (
                <div className="metric-sub tabular-nums">
                  Часы Земли: {displayedClockS.toFixed(1)} с
                </div>
              )}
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
                {displayedState.descentSpeedMs.toFixed(1)} м/с
                <span className="trainer-speed-direction" role="img" aria-label={speedDirectionLabel}>
                  {speedDirectionSymbol}
                </span>
              </div>
              {displayedGhostState ? (
                <div className="metric-sub metric-sub--ghost tabular-nums">
                  Реально: {displayedGhostState.descentSpeedMs.toFixed(1)} м/с (Δ{' '}
                  {(displayedGhostState.descentSpeedMs - displayedState.descentSpeedMs).toFixed(1)})
                </div>
              ) : (
                <div className="metric-sub tabular-nums">
                  При касании ≤ {craft.softLandingMaxSpeedMs} м/с
                </div>
              )}
            </div>

            <div className="metric-card">
              <div className="metric-label">Топливо</div>
              <div className="metric-value">{displayedState.fuelKg.toFixed(1)} кг</div>
              {displayedGhostState ? (
                <div className="metric-sub metric-sub--ghost tabular-nums">
                  Реально: {displayedGhostState.fuelKg.toFixed(1)} кг
                </div>
              ) : (
                <>
                  <div className="fuel-bar-track" aria-hidden="true">
                    <div
                      className={`fuel-bar-fill ${
                        displayedState.fuelKg < craft.returnReserveFuelKg ? 'fuel-bar-fill--low' : ''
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
                      displayedState.fuelKg >= craft.returnReserveFuelKg
                        ? 'fuel-reserve-sub--ok'
                        : 'fuel-reserve-sub--warn'
                    }`}
                  >
                    {displayedState.fuelKg >= craft.returnReserveFuelKg
                      ? `Резерв ${craft.returnReserveFuelKg} кг сохранён`
                      : `Ниже резерва ${craft.returnReserveFuelKg} кг`}
                  </div>
                </>
              )}
            </div>

            <div className="metric-card">
              <div className="metric-label">Тяга (телеметрия)</div>
              <div className="metric-value">{displayedState.actualThrustN.toFixed(0)} Н</div>
              {displayedGhostState ? (
                <div className="metric-sub metric-sub--ghost tabular-nums">
                  Реально: {displayedGhostState.actualThrustN.toFixed(0)} Н (
                  {displayedGhostState.throttlePercent.toFixed(0)}%)
                </div>
              ) : (
                <div className="metric-sub tabular-nums">
                  {displayedState.fuelKg <= 0 && !isFinished
                    ? 'Топливо на исходе'
                    : `${displayedState.throttlePercent.toFixed(0)}% · команда ${commandedThrottle}%`}
                </div>
              )}
            </div>
          </div>

          {isFinished ? (
            <div className="comparison-bar" aria-label="Режим сравнения реальной и задержанной траектории">
              <div className="comparison-bar-top">
                <div className="comparison-bar-title">
                  <span className="panel-title">
                    {showComparison
                      ? `Сравнение: реальный «призрак» против Земли (t = ${displayedClockS.toFixed(1)} с)`
                      : 'Попытка завершена — включите «призрак» для разбора задержки'}
                  </span>
                </div>
                <div className="comparison-bar-actions">
                  <button
                    type="button"
                    className={`btn btn--small ${showComparison ? 'btn--cyan' : 'btn--amber'}`}
                    aria-pressed={showComparison}
                    onClick={handleToggleComparison}
                  >
                    {showComparison ? '✓ Призрак включён' : 'Включить «призрак» сравнения'}
                  </button>
                  {showComparison && (
                    <>
                      <button
                        type="button"
                        className="btn btn--secondary btn--small"
                        onClick={() => {
                          setIsReplaying(false);
                          setReplayIndex(0);
                        }}
                      >
                        ↺ В начало
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary btn--small"
                        onClick={() => {
                          if (!isReplaying) {
                            const trueEndIdx = findFirstTrueEndIndex(earthFlight);
                            if (clampedReplayIndex >= trueEndIdx || maxHistoryIndex - clampedReplayIndex <= 20) {
                              setReplayIndex(0);
                            }
                          }
                          setIsReplaying((r) => !r);
                        }}
                      >
                        {isReplaying ? 'Пауза повтора' : '▶ Воспроизвести повтор'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {showComparison && (
                <div className="scrubber-row">
                  <span className="scrubber-time">0.0 с</span>
                  <input
                    type="range"
                    className="throttle-slider scrubber-slider"
                    aria-label="Момент времени для сравнения реального положения и показаний Земли"
                    min={0}
                    max={maxHistoryIndex}
                    step={1}
                    value={clampedReplayIndex}
                    onChange={(e) => {
                      setIsReplaying(false);
                      setReplayIndex(Number(e.target.value));
                    }}
                  />
                  <span className="scrubber-time">{earthFlight.earthTimeS.toFixed(1)} с</span>
                </div>
              )}
            </div>
          ) : (
            <ManualThrottleBox
              sliderId="earth-throttle-slider"
              label={`Команда тяги с Земли (дойдёт до Луны через +${oneWayDelayText} с)`}
              value={commandedThrottle}
              actualPercent={displayedState.throttlePercent}
              minThrottlePercent={craft.minThrottlePercent}
              onChange={setCommandedThrottle}
            />
          )}
        </section>

        <div className="right-column">
          <TelemetryCharts
            history={earthChartHistory}
            ghostHistory={trueChartHistory}
            cursorTimeS={activeComparisonSample ? activeComparisonSample.earthTimeS : null}
            panelTitle={
              showComparison
                ? 'Сравнение телеметрии (Земля vs Луна)'
                : `Телеметрия оператора на Земле (−${oneWayDelayText} с)`
            }
            primaryLegend={`Земля (−${oneWayDelayText} с)`}
            ghostLegend="Реально на Луне"
            craft={craft}
            initialAltitudeM={earthFlight.trueState.initialAltitudeM}
          />
        </div>
      </main>
    </div>
  );
}
