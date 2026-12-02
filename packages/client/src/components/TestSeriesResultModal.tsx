import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  ALTITUDE_CEILING_MULTIPLIER,
  LEAGUE_DESCRIPTORS,
  MAX_FLIGHT_TIME_S,
  VICTORY_RANK_LABELS,
  type CraftConfig,
  type FlightState,
  type InitialConditions,
  type ProvingGroundSample,
  type TeamTestSeriesSubmissionResponse,
} from '@moonlander/shared';
import {
  advanceReplayClock,
  createInitialReplayClock,
  type ReplayClockState,
} from '../utils/replayPlayback.js';
import { LanderCanvas } from './LanderCanvas.js';
import { describeDescentSpeed } from './ManualFlightControls.js';
import { ReturnToEarthCanvas } from './ReturnToEarthCanvas.js';
import { TelemetryCharts, type TelemetryPoint } from './TelemetryCharts.js';

type ReplaySpeed = 1 | 5 | 10;
const REPLAY_SPEEDS: readonly ReplaySpeed[] = [1, 5, 10];

interface TestSeriesResultModalProps {
  readonly craft: CraftConfig;
  readonly submission: TeamTestSeriesSubmissionResponse;
  readonly isFreeFlight: boolean;
  readonly sessionCode?: string;
  readonly onOpenInProvingGround?: (conditions: InitialConditions) => void;
  readonly onClose: () => void;
}

function sampleToFlightState(
  sample: ProvingGroundSample,
  index: number,
  totalSamples: number,
  initialAltitudeM: number,
  finalState: FlightState,
): FlightState {
  if (index === totalSamples - 1) {
    return finalState;
  }
  return {
    timeS: sample.timeS,
    stepCount: index,
    altitudeM: sample.altitudeM,
    descentSpeedMs: sample.descentSpeedMs,
    fuelKg: sample.fuelKg,
    throttlePercent: sample.throttlePercent,
    actualThrustN: sample.actualThrustN,
    initialAltitudeM,
    outcome: { kind: 'in_flight' },
  };
}

function describeFailureReason(finalState: FlightState): string {
  const outcome = finalState.outcome;
  if (outcome.kind === 'hard_crash') {
    const fuelNote = outcome.fuelExhausted ? ' Топливо выработано в полёте.' : '';
    return `Жёсткий удар о поверхность: ${outcome.touchdownSpeedMs.toFixed(2)} м/с при допустимом пороге ≤ ${outcome.maxAllowedSpeedMs} м/с.${fuelNote}`;
  }
  if (outcome.kind === 'out_of_bounds') {
    return outcome.reason === 'altitude_ceiling'
      ? `Уход с траектории: превышен потолок высоты (${(finalState.initialAltitudeM * ALTITUDE_CEILING_MULTIPLIER).toFixed(0)} м).`
      : `Уход с траектории: превышен лимит времени спуска (${MAX_FLIGHT_TIME_S} с).`;
  }
  return 'Спуск не завершён мягкой посадкой.';
}

function ReturnMissionEmblem() {
  return (
    <span className="ts-return-emblem" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
        <path
          d="M14 2.2L24 7.6V20.4L14 25.8L4 20.4V7.6L14 2.2Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M8.5 19.6C10.3 18.4 12.1 17.9 14 17.9C15.9 17.9 17.7 18.4 19.5 19.6"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M14 16V7.6M14 7.6L10.4 11.2M14 7.6L17.6 11.2"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

interface RunChipData {
  readonly number: number;
  readonly status: 'ok' | 'warn' | 'fail' | 'pending';
  readonly caption: string;
}

function TestSeriesRunsStrip({ runs }: { readonly runs: readonly RunChipData[] }) {
  return (
    <ol className="ts-runs-strip tabular-nums" aria-label="Статус 5 спусков испытательной серии">
      {runs.map((run, idx) => (
        <li
          key={run.number}
          className={`ts-run-chip ts-run-chip--${run.status}`}
          style={{ animationDelay: `${idx * 105}ms` }}
        >
          <span className="ts-run-chip-head">
            <span className="ts-run-chip-num">№{run.number}</span>
            <span className="ts-run-chip-mark" aria-hidden="true">
              {run.status === 'ok' || run.status === 'warn'
                ? '✓'
                : run.status === 'fail'
                  ? '✕'
                  : '—'}
            </span>
          </span>
          <span className="ts-run-chip-caption">{run.caption}</span>
        </li>
      ))}
    </ol>
  );
}

export function TestSeriesResultModal({
  craft,
  submission,
  isFreeFlight,
  sessionCode,
  onOpenInProvingGround,
  onClose,
}: TestSeriesResultModalProps) {
  const { result, isNewBest, bestResult, submissionsCount } = submission;
  const leagueName = LEAGUE_DESCRIPTORS[craft.league].name;

  const failedSamples = result.passed ? [] : result.failedScenario.samples;
  const [replayIndex, setReplayIndex] = useState<number>(() =>
    Math.max(0, failedSamples.length - 1),
  );
  const [replayPlaying, setReplayPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(5);
  const [replayRestartCount, setReplayRestartCount] = useState<number>(0);
  const replaySpeedRef = useRef<ReplaySpeed>(replaySpeed);
  const replayIndexRef = useRef<number>(replayIndex);

  replaySpeedRef.current = replaySpeed;
  replayIndexRef.current = replayIndex;

  const updateReplayIndex = (nextIndex: number) => {
    replayIndexRef.current = nextIndex;
    setReplayIndex(nextIndex);
  };

  useEffect(() => {
    updateReplayIndex(Math.max(0, failedSamples.length - 1));
    setReplayPlaying(false);
  }, [submission, failedSamples.length]);

  useEffect(() => {
    if (!replayPlaying || failedSamples.length <= 1) {
      return;
    }

    let rafId = 0;
    let lastTimestampMs: number | null = null;
    let clock: ReplayClockState = createInitialReplayClock(replayIndexRef.current, true);

    const tick = (timestampMs: number) => {
      if (lastTimestampMs === null) {
        lastTimestampMs = timestampMs;
      }
      const elapsedRealMs = Math.max(0, timestampMs - lastTimestampMs);
      lastTimestampMs = timestampMs;

      const prevIndex = clock.index;
      clock = advanceReplayClock(
        clock,
        elapsedRealMs,
        replaySpeedRef.current,
        failedSamples.length,
      );

      if (clock.index !== prevIndex) {
        updateReplayIndex(clock.index);
      }

      if (clock.playing) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setReplayPlaying(false);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [replayPlaying, replayRestartCount, failedSamples.length]);

  const telemetryHistory: readonly TelemetryPoint[] = useMemo(
    () =>
      failedSamples.map((s) => ({
        timeS: s.timeS,
        altitudeM: s.altitudeM,
        descentSpeedMs: s.descentSpeedMs,
        thrustN: s.actualThrustN,
      })),
    [failedSamples],
  );

  const handleStartReplay = () => {
    if (failedSamples.length <= 1) {
      return;
    }
    updateReplayIndex(0);
    setReplayRestartCount((n) => n + 1);
    setReplayPlaying(true);
  };

  const handleTogglePauseReplay = () => {
    if (replayPlaying) {
      setReplayPlaying(false);
    } else {
      if (replayIndex >= failedSamples.length - 1) {
        updateReplayIndex(0);
      }
      setReplayPlaying(true);
    }
  };

  const modalRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || active === modalRef.current || !modalRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !modalRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [onClose]);

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  if (result.passed) {
    const isReturnRank = result.victoryRank === 'return_to_earth';
    const passedRunChips: readonly RunChipData[] = result.scenarios.map((sc) => ({
      number: sc.scenarioNumber,
      status: sc.returnReserveMet ? 'ok' : 'warn',
      caption: sc.returnReserveMet
        ? `${sc.touchdownSpeedMs.toFixed(1)} м/с · резерв OK`
        : `${sc.touchdownSpeedMs.toFixed(1)} м/с · −${sc.returnReserveDeficitKg.toFixed(0)} кг`,
    }));

    const efficiencyReadout = (
      <>
        {isReturnRank && (
          <div className="ts-return-badge-row">
            <ReturnMissionEmblem />
            <span className="ts-return-rank-tag">Возврат на Землю</span>
          </div>
        )}
        <div className="metric-label">КПД посадки</div>
        <div className="metric-value metric-value--ok">{result.efficiencyPercent.toFixed(2)}%</div>
        <div className="metric-sub">
          Идеальный расход при допустимой скорости касания — {result.totalReferenceFuelKg.toFixed(1)} кг за серию
        </div>
      </>
    );

    return (
      <div
        className="ts-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Итоги испытательной серии"
        onClick={handleBackdropClick}
      >
        <section
          className={`ts-modal tabular-nums ${isReturnRank ? 'ts-modal--wide ts-modal--return' : ''}`}
          ref={modalRef}
          tabIndex={-1}
        >
          <header className="ts-modal-header ts-modal-header--results">
            <div>
              <div className="badge-row">
                <span className={`badge ${isReturnRank ? 'badge--green' : 'badge--amber'}`}>
                  {isReturnRank
                    ? 'Испытательная серия пройдена'
                    : `Ранг победы: ${VICTORY_RANK_LABELS[result.victoryRank]}`}
                </span>
                <span className="badge badge--cyan">Лига: {leagueName}</span>
                <span className="badge">
                  {isFreeFlight ? 'Свободный полёт · локальный зачёт' : `Зачёт сессии урока · попытка №${submissionsCount}`}
                </span>
                {isNewBest && <span className="badge badge--green">Новый лучший результат!</span>}
              </div>
              <h2 className="ts-modal-title">
                {isReturnRank
                  ? VICTORY_RANK_LABELS[result.victoryRank]
                  : 'Испытательная серия пройдена: посадка в один конец'}
              </h2>
            </div>
            <div className="ts-modal-header-actions">
              <a
                className="btn btn--secondary btn--small"
                href={
                  sessionCode
                    ? `/leaderboard?session=${encodeURIComponent(sessionCode)}&league=${craft.league}`
                    : `/leaderboard?league=${craft.league}`
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                {sessionCode ? 'Лидерборд урока' : 'Табло недели'}
              </a>
              <button type="button" className="btn btn--secondary btn--small" onClick={onClose}>
                Закрыть
              </button>
            </div>
          </header>

          <TestSeriesRunsStrip runs={passedRunChips} />

          {isReturnRank ? (
            <div className="ts-return-hero">
              <ReturnToEarthCanvas />
              <div className="ts-return-efficiency">{efficiencyReadout}</div>
            </div>
          ) : (
            <div className="ts-callout ts-callout--amber" role="status">
              Во всех {result.totalScenarios} спусках выполнена мягкая посадка, но до сохранения{' '}
              <strong>резерва возврата</strong> ({result.returnReserveFuelKg} кг) в самом напряжённом
              спуске не хватило <strong>{result.maxReturnReserveDeficitKg.toFixed(1)} кг</strong> топлива.
              Оптимизируйте момент торможения, чтобы получить ранг «Посадка с возвратом».
            </div>
          )}

          <div className={`ts-metrics-grid ${isReturnRank ? 'ts-metrics-grid--return' : ''}`}>
            {!isReturnRank && <div className="metric-card">{efficiencyReadout}</div>}
            <div className="metric-card">
              <div className="metric-label">Расход топлива (серия)</div>
              <div className="metric-value">{result.totalFuelBurnedKg.toFixed(1)} кг</div>
              <div className="metric-sub">
                В среднем {result.averageFuelBurnedKg.toFixed(1)} кг за спуск
              </div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Остаток топлива</div>
              <div className="metric-value">{result.minRemainingFuelKg.toFixed(1)} кг (мин.)</div>
              <div className="metric-sub">
                Средний {result.averageRemainingFuelKg.toFixed(1)} кг · резерв возврата {result.returnReserveFuelKg} кг
              </div>
            </div>
          </div>

          {!isNewBest && bestResult && (
            <div className="ts-callout ts-callout--info">
              Ваш лучший сохранённый результат в лиге «{leagueName}» не перезаписан:{' '}
              <strong>{VICTORY_RANK_LABELS[bestResult.victoryRank]}</strong> · КПД{' '}
              <strong>{bestResult.efficiencyPercent.toFixed(2)}%</strong>.
            </div>
          )}

          <div className="ts-table-wrap">
            <table className="session-table ts-table">
              <thead>
                <tr>
                  <th>Спуск</th>
                  <th>Время</th>
                  <th>Касание</th>
                  <th>Расход</th>
                  <th>Остаток</th>
                  <th>Резерв возврата ({result.returnReserveFuelKg} кг)</th>
                </tr>
              </thead>
              <tbody>
                {result.scenarios.map((sc) => (
                  <tr key={sc.scenarioNumber}>
                    <td>Спуск №{sc.scenarioNumber}</td>
                    <td>{sc.durationS.toFixed(1)} с</td>
                    <td>{sc.touchdownSpeedMs.toFixed(2)} м/с</td>
                    <td>{sc.fuelBurnedKg.toFixed(1)} кг</td>
                    <td>{sc.remainingFuelKg.toFixed(1)} кг</td>
                    <td>
                      {sc.returnReserveMet ? (
                        <span className="ts-status-ok">
                          +{(sc.remainingFuelKg - result.returnReserveFuelKg).toFixed(1)} кг
                        </span>
                      ) : (
                        <span className="ts-status-warn">
                          −{sc.returnReserveDeficitKg.toFixed(1)} кг
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  const { failedScenario } = result;
  const failedRunChips: readonly RunChipData[] = Array.from(
    { length: result.totalScenarios },
    (_, idx) => {
      const scenarioNumber = idx + 1;
      if (scenarioNumber < failedScenario.scenarioNumber) {
        return { number: scenarioNumber, status: 'ok', caption: 'Мягкая посадка' };
      }
      if (scenarioNumber === failedScenario.scenarioNumber) {
        return { number: scenarioNumber, status: 'fail', caption: 'Сбой спуска' };
      }
      return { number: scenarioNumber, status: 'pending', caption: 'Не запущен' };
    },
  );

  const clampedIndex = Math.min(replayIndex, Math.max(0, failedSamples.length - 1));
  const currentSample = failedSamples[clampedIndex];
  const replayFlightState = currentSample
    ? sampleToFlightState(
        currentSample,
        clampedIndex,
        failedSamples.length,
        failedScenario.initialConditions.altitudeM,
        failedScenario.finalState,
      )
    : failedScenario.finalState;

  const { speedClass: replaySpeedClass } = describeDescentSpeed(
    replayFlightState.descentSpeedMs,
    craft,
  );

  return (
    <div
      className="ts-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Разбор ошибки испытательной серии"
      onClick={handleBackdropClick}
    >
      <section className="ts-modal ts-modal--wide tabular-nums" ref={modalRef} tabIndex={-1}>
        <header className="ts-modal-header">
          <div>
            <div className="badge-row">
              <span className="badge badge--amber">
                Зачёт не сдан · спуск №{failedScenario.scenarioNumber} из {result.totalScenarios}
              </span>
              <span className="badge badge--cyan">Лига: {leagueName}</span>
              <span className="badge">
                Успешных до ошибки: {result.passedScenarioCount} из {result.totalScenarios}
              </span>
            </div>
            <h2 className="ts-modal-title">
              Ошибка в спуске №{failedScenario.scenarioNumber}: {describeFailureReason(failedScenario.finalState)}
            </h2>
            <p className="ts-modal-subtitle">
              Параметры проваленного спуска: h₀ = {failedScenario.initialConditions.altitudeM.toFixed(0)} м · v₀ ={' '}
              {failedScenario.initialConditions.descentSpeedMs.toFixed(0)} м/с. Условия остальных скрытых
              сценариев не раскрываются.
            </p>
          </div>
          <div className="ts-modal-header-actions">
            {onOpenInProvingGround && (
              <button
                type="button"
                className="btn btn--primary btn--small"
                onClick={() => onOpenInProvingGround(failedScenario.initialConditions)}
              >
                Открыть в Полигоне
              </button>
            )}
            <button type="button" className="btn btn--secondary btn--small" onClick={onClose}>
              Вернуться в конструктор
            </button>
          </div>
        </header>

        <TestSeriesRunsStrip runs={failedRunChips} />

        {bestResult && (
          <div className="ts-callout ts-callout--info">
            Ваш предыдущий лучший зачёт в лиге «{leagueName}» сохранён:{' '}
            <strong>{VICTORY_RANK_LABELS[bestResult.victoryRank]}</strong> · КПД{' '}
            <strong>{bestResult.efficiencyPercent.toFixed(2)}%</strong>.
          </div>
        )}

        {failedScenario.warnings.length > 0 && (
          <div className="pg-warning-banner" role="alert">
            {failedScenario.warnings.slice(0, 3).map((ev, idx) => (
              <div key={`${idx}-${ev.warning.code}`}>
                ⚠ t = {ev.timeS.toFixed(1)} с: {ev.warning.message}
              </div>
            ))}
          </div>
        )}

        <div className="ts-replay-toolbar">
          <button type="button" className="btn btn--primary btn--small" onClick={handleStartReplay}>
            ▶ Воспроизвести повтор спуска №{failedScenario.scenarioNumber}
          </button>
          <button type="button" className="btn btn--secondary btn--small" onClick={handleTogglePauseReplay}>
            {replayPlaying ? '⏸ Пауза' : '▶ Продолжить'}
          </button>
          <div className="pg-segmented" role="group" aria-label="Скорость повтора">
            {REPLAY_SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                className={`pg-seg-btn ${replaySpeed === speed ? 'pg-seg-btn--active' : ''}`}
                aria-pressed={replaySpeed === speed}
                onClick={() => setReplaySpeed(speed)}
              >
                x{speed}
              </button>
            ))}
          </div>
          <label className="ts-scrubber-label">
            <span>t = {replayFlightState.timeS.toFixed(1)} с</span>
            <input
              type="range"
              min={0}
              max={Math.max(0, failedSamples.length - 1)}
              value={clampedIndex}
              onChange={(e) => {
                setReplayPlaying(false);
                setReplayIndex(Number(e.target.value));
              }}
              aria-label="Шкала времени повтора проваленного спуска"
            />
          </label>
        </div>

        <div className="ts-replay-grid">
          <div className="ts-replay-scene">
            <div className="scene-wrapper pg-scene-wrapper">
              <LanderCanvas state={replayFlightState} craft={craft} />
            </div>
            <div className="instruments-strip pg-instruments-strip">
              <div className="metric-card">
                <div className="metric-label">Высота h</div>
                <div className="metric-value">{replayFlightState.altitudeM.toFixed(1)} м</div>
              </div>
              <div className="metric-card">
                <div className="metric-label">Скорость v</div>
                <div className={`metric-value ${replaySpeedClass}`}>
                  {replayFlightState.descentSpeedMs.toFixed(1)} м/с
                </div>
              </div>
              <div className="metric-card">
                <div className="metric-label">Топливо</div>
                <div className="metric-value">{replayFlightState.fuelKg.toFixed(1)} кг</div>
              </div>
              <div className="metric-card">
                <div className="metric-label">Тяга F</div>
                <div className="metric-value">{replayFlightState.actualThrustN.toFixed(0)} Н</div>
              </div>
            </div>
          </div>

          <div className="ts-replay-charts">
            <TelemetryCharts
              history={telemetryHistory}
              cursorTimeS={replayFlightState.timeS}
              panelTitle={`Телеметрия спуска №${failedScenario.scenarioNumber}`}
              craft={craft}
              initialAltitudeM={failedScenario.initialConditions.altitudeM}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
