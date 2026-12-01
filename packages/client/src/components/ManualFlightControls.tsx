import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { CraftConfig } from '@moonlander/shared';

const THROTTLE_PRESETS = [0, 25, 50, 75, 100] as const;

export function describeDescentSpeed(descentSpeedMs: number, craft: CraftConfig) {
  const speedClass =
    descentSpeedMs <= craft.softLandingMaxSpeedMs && descentSpeedMs >= 0
      ? 'metric-value--ok'
      : descentSpeedMs > craft.softLandingMaxSpeedMs * 2
        ? 'metric-value--danger'
        : 'metric-value--warn';

  const [speedDirectionSymbol, speedDirectionLabel] =
    descentSpeedMs > 0.05
      ? ['↓', 'снижение к Луне']
      : descentSpeedMs < -0.05
        ? ['↑', 'подъём вверх']
        : ['≈', 'зависание'];

  return {
    speedClass,
    speedDirection: `${speedDirectionSymbol} ${speedDirectionLabel}`,
    speedDirectionSymbol,
    speedDirectionLabel,
  };
}

export function useManualThrottleShortcuts(
  isInFlightRef: MutableRefObject<boolean>,
  setCommandedThrottle: Dispatch<SetStateAction<number>>,
  onRestart: () => void,
  onTogglePause?: () => void,
) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const isTextControl =
        target instanceof HTMLInputElement && target.type !== 'range'
          ? true
          : target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
      if (isTextControl) {
        return;
      }

      if (event.code === 'KeyR') {
        onRestart();
        return;
      }
      if (!isInFlightRef.current) {
        return;
      }

      if (event.code === 'Space' && onTogglePause && !(target instanceof HTMLButtonElement)) {
        event.preventDefault();
        onTogglePause();
        return;
      }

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
  }, [isInFlightRef, setCommandedThrottle, onRestart, onTogglePause]);
}

interface KeyboardControlsCardProps {
  readonly title?: string;
  readonly note?: string;
}

export function KeyboardControlsCard({
  title = 'Управление с клавиатуры',
  note,
}: KeyboardControlsCardProps) {
  return (
    <section className="panel keyboard-card" aria-label="Управление с клавиатуры">
      <h2 className="panel-title">{title}</h2>
      {note && <p className="delay-card-note">{note}</p>}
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
          <span>Пауза / продолжить</span>
          <span className="hotkey-keys">
            <kbd className="kbd">Space</kbd>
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
  );
}

interface ManualThrottleBoxProps {
  readonly sliderId: string;
  readonly label: string;
  readonly value: number;
  readonly minThrottlePercent?: number;
  readonly disabled?: boolean;
  readonly onChange: (throttlePercent: number) => void;
}

export function ManualThrottleBox({
  sliderId,
  label,
  value,
  minThrottlePercent = 0,
  disabled = false,
  onChange,
}: ManualThrottleBoxProps) {
  const clampedToFloor = value > 0 && value < minThrottlePercent;

  return (
    <div className="throttle-box">
      <div className="throttle-header">
        <label htmlFor={sliderId} className="panel-title">
          {label}
        </label>
        <span className="throttle-percent">
          {clampedToFloor ? `${value}% → мин. ${minThrottlePercent}%` : `${value}%`}
        </span>
      </div>
      <input
        id={sliderId}
        className="throttle-slider"
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="preset-row">
        {THROTTLE_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={disabled}
            aria-pressed={value === preset}
            className={`preset-btn ${value === preset ? 'preset-btn--active' : ''}`}
            onClick={() => onChange(preset)}
          >
            {preset}%
          </button>
        ))}
      </div>
    </div>
  );
}
