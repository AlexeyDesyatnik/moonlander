import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  AUTOPILOT_MEMORY_SLOTS,
  MAX_FLIGHT_TIME_S,
  SIMULATION_DT_S,
  createInitialAutopilotMemory,
  createInitialFlightState,
  generateProvingGroundInitialConditions,
  programUsesMemory,
  stepAutopilotFlight,
  type AutopilotMemoryState,
  type AutopilotProgram,
  type AutopilotRuntimeWarning,
  type CraftConfig,
  type FlightState,
  type InitialConditions,
  type ProvingGroundScenarioMode,
} from '@moonlander/shared';
import { LanderCanvas } from './LanderCanvas.js';
import { describeDescentSpeed } from './ManualFlightControls.js';
import { TelemetryCharts, type TelemetryPoint } from './TelemetryCharts.js';

export type PlaybackSpeed = 1 | 5 | 10;

const PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [1, 5, 10];
const MAX_STEPS_PER_FRAME = 20;

interface ProvingGroundPanelProps {
  readonly craft: CraftConfig;
  readonly program: AutopilotProgram;
  readonly programValid: boolean;
  readonly programRevision: number;
  readonly customConditions?: InitialConditions | null;
  readonly onClearCustomConditions?: () => void;
}

type RunStatus = 'idle' | 'running' | 'paused' | 'finished';

function toTelemetryPoint(state: FlightState): TelemetryPoint {
  return {
    timeS: state.timeS,
    altitudeM: state.altitudeM,
    descentSpeedMs: state.descentSpeedMs,
    thrustN: state.actualThrustN,
  };
}

function formatMemoryValue(value: number): string {
  if (Math.abs(value) >= 1000 || (value !== 0 && Math.abs(value) < 0.01)) {
    return value.toExponential(2);
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function createRandomSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint32Array(2);
    crypto.getRandomValues(bytes);
    return `${bytes[0]!.toString(16)}-${bytes[1]!.toString(16)}`;
  }
  return `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

export function ProvingGroundPanel({
  craft,
  program,
  programValid,
  programRevision,
  customConditions = null,
  onClearCustomConditions,
}: ProvingGroundPanelProps) {
  const [scenarioMode, setScenarioMode] = useState<ProvingGroundScenarioMode>('nominal');
  const [randomSeed, setRandomSeed] = useState<string>(() => createRandomSeed());
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [runStatus, setRunStatus] = useState<RunStatus>('idle');
  const [launchedRevision, setLaunchedRevision] = useState<number>(programRevision);

  const initialConditions: InitialConditions = useMemo(
    () =>
      customConditions ??
      generateProvingGroundInitialConditions(craft.league, scenarioMode, randomSeed),
    [customConditions, craft.league, scenarioMode, randomSeed],
  );

  const initialFlightState = useMemo(
    () => createInitialFlightState(craft, initialConditions),
    [craft, initialConditions],
  );

  const [flightState, setFlightState] = useState<FlightState>(initialFlightState);
  const [history, setHistory] = useState<readonly TelemetryPoint[]>(() => [
    toTelemetryPoint(initialFlightState),
  ]);
  const [commandedThrottle, setCommandedThrottle] = useState<number>(0);
  const [memoryState, setMemoryState] = useState<AutopilotMemoryState>(() =>
    createInitialAutopilotMemory(),
  );
  const [runtimeWarnings, setRuntimeWarnings] = useState<readonly AutopilotRuntimeWarning[]>([]);

  const stateRef = useRef<FlightState>(flightState);
  const memoryRef = useRef<AutopilotMemoryState>(memoryState);
  const statusRef = useRef<RunStatus>(runStatus);
  const speedRef = useRef<PlaybackSpeed>(playbackSpeed);
  const activeProgramRef = useRef<AutopilotProgram>(program);
  const craftRef = useRef<CraftConfig>(craft);

  speedRef.current = playbackSpeed;
  statusRef.current = runStatus;
  craftRef.current = craft;

  const initializeFlightRun = useCallback(
    (nextState: FlightState, nextStatus: 'idle' | 'running', nextProgram?: AutopilotProgram) => {
      const freshMemory = createInitialAutopilotMemory();
      stateRef.current = nextState;
      memoryRef.current = freshMemory;
      if (nextProgram) {
        activeProgramRef.current = nextProgram;
      }
      statusRef.current = nextStatus;
      setFlightState(nextState);
      setHistory([toTelemetryPoint(nextState)]);
      setCommandedThrottle(0);
      setMemoryState(freshMemory);
      setRuntimeWarnings([]);
      setRunStatus(nextStatus);
    },
    [],
  );

  // Reset Proving Ground cleanly whenever craft (league) or scenario conditions change
  useEffect(() => {
    initializeFlightRun(initialFlightState, 'idle');
  }, [initialFlightState, initializeFlightRun]);

  const handleLaunch = useCallback(() => {
    if (!programValid) {
      return;
    }
    initializeFlightRun(createInitialFlightState(craft, initialConditions), 'running', program);
    setLaunchedRevision(programRevision);
  }, [craft, initialConditions, initializeFlightRun, program, programRevision, programValid]);

  const handleTogglePause = useCallback(() => {
    setRunStatus((prev) => {
      if (prev === 'running') {
        statusRef.current = 'paused';
        return 'paused';
      }
      if (prev === 'paused') {
        statusRef.current = 'running';
        return 'running';
      }
      return prev;
    });
  }, []);

  const handleRollRandomScenario = useCallback(() => {
    onClearCustomConditions?.();
    setScenarioMode('random');
    setRandomSeed(createRandomSeed());
  }, [onClearCustomConditions]);

  // Keyboard shortcuts: Ctrl+Enter launches/restarts, Space pauses/resumes
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        handleLaunch();
        return;
      }
      if (event.code === 'Space' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const isInteractive =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLButtonElement ||
          Boolean(target?.closest('.blocklyWidgetDiv, .blocklyHtmlInput'));
        if (!isInteractive && (statusRef.current === 'running' || statusRef.current === 'paused')) {
          event.preventDefault();
          handleTogglePause();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleLaunch, handleTogglePause]);

  // Fixed-step animation loop with variable playback speed (x1, x5, x10)
  useEffect(() => {
    let rafId = 0;
    let lastTimestampMs: number | null = null;
    let accumulatorS = 0;

    const tick = (timestampMs: number) => {
      if (lastTimestampMs === null) {
        lastTimestampMs = timestampMs;
      }
      const deltaS = Math.min(0.1, Math.max(0, (timestampMs - lastTimestampMs) / 1000));
      lastTimestampMs = timestampMs;

      if (statusRef.current === 'running' && stateRef.current.outcome.kind === 'in_flight') {
        accumulatorS += deltaS * speedRef.current;
        const newPoints: TelemetryPoint[] = [];
        const newWarnings: AutopilotRuntimeWarning[] = [];
        let lastCommanded = 0;
        let stepsThisFrame = 0;

        while (
          accumulatorS >= SIMULATION_DT_S &&
          stateRef.current.outcome.kind === 'in_flight' &&
          stepsThisFrame < MAX_STEPS_PER_FRAME
        ) {
          const stepResult = stepAutopilotFlight(
            stateRef.current,
            craftRef.current,
            activeProgramRef.current,
            undefined,
            memoryRef.current,
          );
          stateRef.current = stepResult.state;
          memoryRef.current = stepResult.memory;
          lastCommanded = stepResult.commandedThrottlePercent;
          newPoints.push(toTelemetryPoint(stepResult.state));
          if (stepResult.warnings.length > 0) {
            newWarnings.push(...stepResult.warnings);
          }
          accumulatorS -= SIMULATION_DT_S;
          stepsThisFrame += 1;
        }

        if (stepsThisFrame >= MAX_STEPS_PER_FRAME) {
          accumulatorS = 0;
        }

        if (newPoints.length > 0) {
          setFlightState(stateRef.current);
          setMemoryState(memoryRef.current);
          setCommandedThrottle(lastCommanded);
          setHistory((prev) => [...prev, ...newPoints]);
          if (newWarnings.length > 0) {
            setRuntimeWarnings((prev) => {
              const seen = new Set(prev.map((w) => `${w.code}:${w.message}`));
              const merged = [...prev];
              for (const w of newWarnings) {
                const key = `${w.code}:${w.message}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  merged.push(w);
                }
              }
              return merged;
            });
          }
          if (stateRef.current.outcome.kind !== 'in_flight') {
            statusRef.current = 'finished';
            setRunStatus('finished');
          }
        }
      } else {
        accumulatorS = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const fuelPercent = craft.initialFuelKg > 0 ? (flightState.fuelKg / craft.initialFuelKg) * 100 : 0;
  const reservePercent =
    craft.initialFuelKg > 0 ? (craft.returnReserveFuelKg / craft.initialFuelKg) * 100 : 0;
  const { speedClass, speedDirection } = describeDescentSpeed(flightState.descentSpeedMs, craft);
  const isActive = runStatus === 'running' || runStatus === 'paused';
  const programChangedSinceLaunch = runStatus !== 'idle' && launchedRevision !== programRevision;
  const showMemoryStrip = useMemo(
    () =>
      programUsesMemory(program) ||
      AUTOPILOT_MEMORY_SLOTS.some((slot) => memoryState[slot] !== 0),
    [program, memoryState],
  );

  return (
    <section className="panel panel--grow proving-ground-panel" aria-label="Отладочный полигон">
      <div className="pg-header">
        <div className="pg-title-row">
          <h2 className="panel-title">Полигон (отладочный запуск)</h2>
          <span className="pg-scenario-pill">
            h₀ = {initialConditions.altitudeM.toFixed(0)} м · v₀ ={' '}
            {initialConditions.descentSpeedMs.toFixed(0)} м/с
          </span>
        </div>

        <div className="pg-controls-bar">
          <div className="pg-segmented" role="group" aria-label="Отладочный сценарий полигона">
            <button
              type="button"
              className={`pg-seg-btn ${!customConditions && scenarioMode === 'nominal' ? 'pg-seg-btn--active' : ''}`}
              aria-pressed={!customConditions && scenarioMode === 'nominal'}
              onClick={() => {
                onClearCustomConditions?.();
                setScenarioMode('nominal');
              }}
            >
              Типовой
            </button>
            <button
              type="button"
              className={`pg-seg-btn ${!customConditions && scenarioMode === 'random' ? 'pg-seg-btn--active' : ''}`}
              aria-pressed={!customConditions && scenarioMode === 'random'}
              onClick={() => {
                onClearCustomConditions?.();
                setScenarioMode('random');
              }}
            >
              Случайный
            </button>
            {!customConditions && scenarioMode === 'random' && (
              <button
                type="button"
                className="pg-seg-btn"
                onClick={handleRollRandomScenario}
                title="Сгенерировать новую случайную высоту и скорость"
              >
                ↻ Новые
              </button>
            )}
            {customConditions && (
              <span className="pg-seg-btn pg-seg-btn--active" title="Условия проваленного спуска из серии">
                Из серии
              </span>
            )}
          </div>

          <div className="pg-playback-actions">
            <button
              type="button"
              className="btn btn--cyan btn--small"
              onClick={handleLaunch}
              disabled={!programValid}
              title="Запустить автопилот в полигоне (Ctrl+Enter)"
            >
              {runStatus === 'idle' ? '▶ Запустить' : '↺ Заново'}
            </button>

            <button
              type="button"
              className={`btn btn--small ${runStatus === 'paused' ? 'btn--amber' : 'btn--secondary'}`}
              onClick={handleTogglePause}
              disabled={!isActive}
            >
              {runStatus === 'paused' ? '▶ Продолжить' : '⏸ Пауза'}
            </button>

            <div className="pg-segmented" role="group" aria-label="Скорость воспроизведения">
              {PLAYBACK_SPEEDS.map((speed) => (
                <button
                  key={speed}
                  type="button"
                  className={`pg-seg-btn ${playbackSpeed === speed ? 'pg-seg-btn--active' : ''}`}
                  aria-pressed={playbackSpeed === speed}
                  onClick={() => setPlaybackSpeed(speed)}
                >
                  x{speed}
                </button>
              ))}
            </div>
          </div>
        </div>

        {runtimeWarnings.length > 0 && (
          <div className="pg-warning-banner" role="alert">
            {runtimeWarnings.map((warning) => (
              <div key={`${warning.code}:${warning.message}`}>⚠ {warning.message}</div>
            ))}
          </div>
        )}
      </div>

      <div className="pg-body">
        <div className="pg-scene-col">
          <div className="scene-wrapper pg-scene-wrapper">
            <LanderCanvas state={flightState} craft={craft} />

            {programChangedSinceLaunch && (
              <div className="pg-stale-banner pg-stale-banner--overlay" role="status">
                <span>Программа изменена.</span>
                <button
                  type="button"
                  className="btn btn--cyan btn--small"
                  onClick={handleLaunch}
                  disabled={!programValid}
                >
                  Перезапустить
                </button>
              </div>
            )}

            {runStatus === 'paused' && (
              <div className="delay-live-pill">ПАУЗА · t = {flightState.timeS.toFixed(1)} с</div>
            )}

            {flightState.outcome.kind === 'soft_landing' && (
              <section className="outcome-overlay outcome-overlay--soft" role="status">
                <div>
                  <h3 className="outcome-title">Мягкая посадка в полигоне!</h3>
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
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  onClick={handleLaunch}
                  disabled={!programValid}
                >
                  ↺ Заново
                </button>
              </section>
            )}

            {flightState.outcome.kind === 'hard_crash' && (
              <section className="outcome-overlay outcome-overlay--crash" role="status">
                <div>
                  <h3 className="outcome-title">Жёсткий удар о поверхность</h3>
                  <p className="outcome-details">
                    Скорость спуска:{' '}
                    <strong>{flightState.outcome.touchdownSpeedMs.toFixed(2)} м/с</strong> (порог ≤{' '}
                    {flightState.outcome.maxAllowedSpeedMs} м/с)
                    {flightState.outcome.fuelExhausted ? ' · Топливо выработано в полёте.' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  onClick={handleLaunch}
                  disabled={!programValid}
                >
                  ↺ Заново
                </button>
              </section>
            )}

            {flightState.outcome.kind === 'out_of_bounds' && (
              <section className="outcome-overlay outcome-overlay--oob" role="status">
                <div>
                  <h3 className="outcome-title">Уход с траектории</h3>
                  <p className="outcome-details">
                    {flightState.outcome.reason === 'altitude_ceiling'
                      ? `Превышен потолок высоты (${flightState.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER} м).`
                      : `Превышен лимит времени манёвра (${MAX_FLIGHT_TIME_S} с).`}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  onClick={handleLaunch}
                  disabled={!programValid}
                >
                  ↺ Заново
                </button>
              </section>
            )}
          </div>

          <div className="instruments-strip pg-instruments-strip">
            <div className="metric-card">
              <div className="metric-label">Высота h</div>
              <div className="metric-value">{flightState.altitudeM.toFixed(1)} м</div>
              <div className="metric-sub tabular-nums">t = {flightState.timeS.toFixed(1)} с</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Скорость v</div>
              <div className={`metric-value ${speedClass}`}>
                {flightState.descentSpeedMs.toFixed(1)} м/с
              </div>
              <div className="metric-sub">{speedDirection}</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Топливо</div>
              <div className="metric-value">{flightState.fuelKg.toFixed(1)} кг</div>
              <div className="fuel-bar-track" aria-hidden="true">
                <div
                  className="fuel-bar-fill"
                  style={{ width: `${Math.max(0, Math.min(100, fuelPercent))}%` }}
                />
                <div
                  className="fuel-reserve-marker"
                  style={{ left: `${Math.max(0, Math.min(100, reservePercent))}%` }}
                  title={`Резерв возврата: ${craft.returnReserveFuelKg} кг`}
                />
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Тяга F</div>
              <div className="metric-value">{flightState.actualThrustN.toFixed(0)} Н</div>
              <div className="metric-sub tabular-nums">
                {flightState.throttlePercent.toFixed(0)}% · цель {commandedThrottle.toFixed(0)}%
              </div>
            </div>
          </div>

          {showMemoryStrip && (
            <div className="pg-memory-strip" aria-label="Бортовая межшаговая память">
              <span className="pg-memory-label">Память</span>
              {AUTOPILOT_MEMORY_SLOTS.map((slot) => (
                <div key={slot} className="pg-memory-cell">
                  <span className="pg-memory-slot">{slot}</span>
                  <span className="pg-memory-val">{formatMemoryValue(memoryState[slot])}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="pg-charts-col">
          <TelemetryCharts
            history={history}
            panelTitle="Графики полигона"
            craft={craft}
            initialAltitudeM={flightState.initialAltitudeM}
          />
        </div>
      </div>
    </section>
  );
}
