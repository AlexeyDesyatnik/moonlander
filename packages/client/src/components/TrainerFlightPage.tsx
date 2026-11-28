import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  DEFAULT_FREE_FLIGHT_CADET_CRAFT,
  DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS,
  MAX_FLIGHT_TIME_S,
  SIMULATION_DT_S,
  createInitialFlightState,
  stepFlight,
  type FlightState,
} from '@moonlander/shared';
import { CraftPassportCard } from './CraftPassportCard.js';
import { LanderCanvas } from './LanderCanvas.js';
import { TelemetryCharts, type TelemetryPoint } from './TelemetryCharts.js';

interface TrainerFlightPageProps {
  readonly onExitToHome: () => void;
}

const THROTTLE_PRESETS = [0, 25, 50, 75, 100] as const;

function toTelemetryPoint(state: FlightState): TelemetryPoint {
  return {
    timeS: state.timeS,
    altitudeM: state.altitudeM,
    descentSpeedMs: state.descentSpeedMs,
    thrustN: state.actualThrustN,
  };
}

export function TrainerFlightPage({ onExitToHome }: TrainerFlightPageProps) {
  const craft = DEFAULT_FREE_FLIGHT_CADET_CRAFT;
  const initialConditions = DEFAULT_FREE_FLIGHT_INITIAL_CONDITIONS;

  const [flightState, setFlightState] = useState<FlightState>(() =>
    createInitialFlightState(craft, initialConditions),
  );
  const [history, setHistory] = useState<readonly TelemetryPoint[]>(() => [
    toTelemetryPoint(createInitialFlightState(craft, initialConditions)),
  ]);
  const [commandedThrottle, setCommandedThrottle] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [attemptNumber, setAttemptNumber] = useState<number>(1);

  const stateRef = useRef<FlightState>(flightState);
  const throttleRef = useRef<number>(commandedThrottle);
  const pausedRef = useRef<boolean>(isPaused);

  useEffect(() => {
    throttleRef.current = commandedThrottle;
  }, [commandedThrottle]);

  useEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);

  const handleRestart = useCallback(() => {
    const fresh = createInitialFlightState(craft, initialConditions);
    stateRef.current = fresh;
    throttleRef.current = 0;
    pausedRef.current = false;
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

  // Keyboard shortcuts for smooth manual thrust control
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'KeyR') {
        handleRestart();
        return;
      }
      if (stateRef.current.outcome.kind !== 'in_flight') {
        return;
      }

      const target = event.target as HTMLElement | null;
      const isRangeInput = target instanceof HTMLInputElement && target.type === 'range';

      if (event.code === 'KeyW' || (!isRangeInput && event.code === 'ArrowUp')) {
        event.preventDefault();
        setCommandedThrottle((v) => Math.min(100, v + 10));
      } else if (event.code === 'KeyS' || (!isRangeInput && event.code === 'ArrowDown')) {
        event.preventDefault();
        setCommandedThrottle((v) => Math.max(0, v - 10));
      } else if (event.code === 'KeyX' || event.code === 'Digit0') {
        setCommandedThrottle(0);
      } else if (event.code === 'KeyF') {
        setCommandedThrottle(100);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRestart]);

  const fuelPercent = craft.initialFuelKg > 0 ? (flightState.fuelKg / craft.initialFuelKg) * 100 : 0;
  const reservePercent =
    craft.initialFuelKg > 0 ? (craft.returnReserveFuelKg / craft.initialFuelKg) * 100 : 0;
  const isFinished = flightState.outcome.kind !== 'in_flight';

  const speedClass =
    flightState.descentSpeedMs <= craft.softLandingMaxSpeedMs && flightState.descentSpeedMs >= 0
      ? 'metric-value--ok'
      : flightState.descentSpeedMs > craft.softLandingMaxSpeedMs * 2
        ? 'metric-value--danger'
        : 'metric-value--warn';

  const speedDirection =
    flightState.descentSpeedMs > 0.05
      ? '↓ снижение к Луне'
      : flightState.descentSpeedMs < -0.05
        ? '↑ подъём вверх'
        : '≈ зависание';

  return (
    <div className="flight-shell">
      <header className="topbar">
        <div className="topbar-left">
          <span className="topbar-title">Moonlander</span>
          <span className="badge badge--cyan">Свободный полёт</span>
          <span className="badge">Лига: Курсанты</span>
          <span className="badge badge--amber">Этап миссии: Тренажёр</span>
          <span className="badge">Попытка #{attemptNumber}</span>
        </div>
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
            Начать новую попытку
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
          <CraftPassportCard craft={craft} />

          <section className="panel keyboard-card" aria-label="Управление с клавиатуры">
            <h2 className="panel-title">Управление с клавиатуры</h2>
            <ul className="hotkey-list">
              <li className="hotkey-item">
                <span>Увеличить тягу (+10%)</span>
                <span className="hotkey-keys">
                  <kbd className="kbd">W</kbd>
                  <span className="kbd-sep">/</span>
                  <kbd className="kbd">↑</kbd>
                </span>
              </li>
              <li className="hotkey-item">
                <span>Уменьшить тягу (−10%)</span>
                <span className="hotkey-keys">
                  <kbd className="kbd">S</kbd>
                  <span className="kbd-sep">/</span>
                  <kbd className="kbd">↓</kbd>
                </span>
              </li>
              <li className="hotkey-item">
                <span>Полная тяга (100%)</span>
                <span className="hotkey-keys">
                  <kbd className="kbd">F</kbd>
                </span>
              </li>
              <li className="hotkey-item">
                <span>Выключить двигатель (0%)</span>
                <span className="hotkey-keys">
                  <kbd className="kbd">X</kbd>
                  <span className="kbd-sep">/</span>
                  <kbd className="kbd">0</kbd>
                </span>
              </li>
              <li className="hotkey-item">
                <span>Начать новую попытку</span>
                <span className="hotkey-keys">
                  <kbd className="kbd">R</kbd>
                </span>
              </li>
            </ul>
          </section>
        </div>

        <section className="panel panel--grow center-column" aria-label="Сцена спуска и ручное управление">
          <div className="scene-wrapper">
            <LanderCanvas state={flightState} craft={craft} />

            {flightState.outcome.kind === 'soft_landing' && (
              <section className="outcome-overlay outcome-overlay--soft" role="status">
                <div>
                  <h2 className="outcome-title">Мягкая посадка!</h2>
                  <p className="outcome-details">
                    Касание: <strong>{flightState.outcome.touchdownSpeedMs.toFixed(2)} м/с</strong>{' '}
                    (≤ {craft.softLandingMaxSpeedMs} м/с) · Топливо:{' '}
                    <strong>{flightState.outcome.remainingFuelKg.toFixed(1)} кг</strong>{' '}
                    ({flightState.outcome.returnReserveMet ? 'Резерв возврата сохранён' : `ниже резерва ${craft.returnReserveFuelKg} кг`}) ·{' '}
                    <strong>{flightState.timeS.toFixed(1)} с</strong>
                  </p>
                </div>
                <button type="button" className="btn btn--primary btn--small" onClick={handleRestart}>
                  Новая попытка (R)
                </button>
              </section>
            )}

            {flightState.outcome.kind === 'hard_crash' && (
              <section className="outcome-overlay outcome-overlay--crash" role="status">
                <div>
                  <h2 className="outcome-title">Жёсткий удар о поверхность Луны</h2>
                  <p className="outcome-details">
                    Скорость спуска: <strong>{flightState.outcome.touchdownSpeedMs.toFixed(2)} м/с</strong>{' '}
                    (порог ≤ {flightState.outcome.maxAllowedSpeedMs} м/с)
                    {flightState.outcome.fuelExhausted ? ' · Топливо выработано в полёте.' : ''}
                  </p>
                </div>
                <button type="button" className="btn btn--primary btn--small" onClick={handleRestart}>
                  Новая попытка (R)
                </button>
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
                  </p>
                </div>
                <button type="button" className="btn btn--primary btn--small" onClick={handleRestart}>
                  Новая попытка (R)
                </button>
              </section>
            )}
          </div>

          <div className="instruments-strip">
            <div className="metric-card">
              <div className="metric-label">Высота h</div>
              <div className="metric-value">{flightState.altitudeM.toFixed(1)} м</div>
              <div className="metric-sub">Время: {flightState.timeS.toFixed(1)} с</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Скорость спуска v</div>
              <div className={`metric-value ${speedClass}`}>
                {flightState.descentSpeedMs.toFixed(1)} м/с
              </div>
              <div className="metric-sub">{speedDirection}</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Топливо m_fuel</div>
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
              <div className="metric-label">Фактическая тяга F</div>
              <div className="metric-value">{flightState.actualThrustN.toFixed(0)} Н</div>
              <div className="metric-sub">
                {flightState.fuelKg <= 0 && !isFinished
                  ? 'Топливо на исходе'
                  : `${flightState.throttlePercent.toFixed(0)}% от F_max`}
              </div>
            </div>
          </div>

          <div className="throttle-box">
            <div className="throttle-header">
              <label htmlFor="throttle-slider" className="panel-title">
                Целевая тяга двигателя
              </label>
              <span className="throttle-percent">{commandedThrottle}%</span>
            </div>
            <input
              id="throttle-slider"
              className="throttle-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={commandedThrottle}
              disabled={isFinished}
              onChange={(e) => setCommandedThrottle(Number(e.target.value))}
            />
            <div className="preset-row">
              {THROTTLE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={isFinished}
                  className={`preset-btn ${commandedThrottle === preset ? 'preset-btn--active' : ''}`}
                  onClick={() => setCommandedThrottle(preset)}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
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
