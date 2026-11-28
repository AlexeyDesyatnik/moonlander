import { describe, expect, it } from 'vitest';
import {
  canSkipTrainer,
  createInitialMissionProgression,
  isStageUnlocked,
  recordCompletedAttempt,
  selectMissionStage,
  skipTrainerToEarthControl,
  type FlightOutcome,
} from '../src/index.js';

const softLanding: FlightOutcome = {
  kind: 'soft_landing',
  touchdownSpeedMs: 2.1,
  remainingFuelKg: 240,
  returnReserveMet: true,
};

const hardCrash: FlightOutcome = {
  kind: 'hard_crash',
  touchdownSpeedMs: 14.5,
  maxAllowedSpeedMs: 5,
  fuelExhausted: false,
};

const outOfBounds: FlightOutcome = {
  kind: 'out_of_bounds',
  reason: 'altitude_ceiling',
};

describe('Seam 1: Mission stage progression', () => {
  it('starts on trainer with earth_control and autopilot locked and rejects switching to locked stages', () => {
    const initial = createInitialMissionProgression();

    expect(initial.currentStage).toBe('trainer');
    expect(initial.unlockedStages).toEqual(['trainer']);
    expect(isStageUnlocked(initial, 'trainer')).toBe(true);
    expect(isStageUnlocked(initial, 'earth_control')).toBe(false);
    expect(isStageUnlocked(initial, 'autopilot')).toBe(false);
    expect(canSkipTrainer(initial)).toBe(false);

    expect(selectMissionStage(initial, 'earth_control').currentStage).toBe('trainer');
    expect(selectMissionStage(initial, 'autopilot').currentStage).toBe('trainer');
  });

  it('unlocks earth_control immediately after 1 soft landing in trainer without unlocking autopilot', () => {
    let p = createInitialMissionProgression();
    p = recordCompletedAttempt(p, 'trainer', { kind: 'in_flight' });
    expect(p.trainerAttempts).toBe(0);

    p = recordCompletedAttempt(p, 'trainer', softLanding);
    expect(p.trainerAttempts).toBe(1);
    expect(p.trainerSoftLandings).toBe(1);
    expect(isStageUnlocked(p, 'earth_control')).toBe(true);
    expect(isStageUnlocked(p, 'autopilot')).toBe(false);
    expect(canSkipTrainer(p)).toBe(false);

    const switched = selectMissionStage(p, 'earth_control');
    expect(switched.currentStage).toBe('earth_control');
  });

  it('allows skipping trainer to earth_control only after 3 completed attempts', () => {
    let p = createInitialMissionProgression();

    p = recordCompletedAttempt(p, 'trainer', hardCrash);
    expect(canSkipTrainer(p)).toBe(false);
    expect(isStageUnlocked(skipTrainerToEarthControl(p), 'earth_control')).toBe(false);

    p = recordCompletedAttempt(p, 'trainer', outOfBounds);
    expect(canSkipTrainer(p)).toBe(false);
    expect(isStageUnlocked(skipTrainerToEarthControl(p), 'earth_control')).toBe(false);

    p = recordCompletedAttempt(p, 'trainer', hardCrash);
    expect(p.trainerAttempts).toBe(3);
    expect(canSkipTrainer(p)).toBe(true);
    expect(isStageUnlocked(p, 'earth_control')).toBe(false);

    p = skipTrainerToEarthControl(p);
    expect(p.trainerSkipped).toBe(true);
    expect(p.currentStage).toBe('earth_control');
    expect(isStageUnlocked(p, 'earth_control')).toBe(true);
    expect(canSkipTrainer(p)).toBe(false);
  });

  it('unlocks autopilot after 1 completed attempt on earth_control without requiring soft landing', () => {
    // Recording an earth_control attempt before earth_control is unlocked must be ignored
    const lockedAttempt = recordCompletedAttempt(
      createInitialMissionProgression(),
      'earth_control',
      hardCrash,
    );
    expect(isStageUnlocked(lockedAttempt, 'autopilot')).toBe(false);
    expect(lockedAttempt.earthControlAttempts).toBe(0);

    // Unlock earth_control via trainer soft landing, then crash once on earth_control
    let p = recordCompletedAttempt(createInitialMissionProgression(), 'trainer', softLanding);
    p = selectMissionStage(p, 'earth_control');
    p = recordCompletedAttempt(p, 'earth_control', hardCrash);

    expect(p.earthControlAttempts).toBe(1);
    expect(p.earthControlSoftLandings).toBe(0);
    expect(isStageUnlocked(p, 'autopilot')).toBe(true);

    // Second attempt (out of bounds or soft landing) preserves unlock and increments counters
    p = recordCompletedAttempt(p, 'earth_control', softLanding);
    expect(p.earthControlAttempts).toBe(2);
    expect(p.earthControlSoftLandings).toBe(1);
    expect(isStageUnlocked(p, 'autopilot')).toBe(true);
  });

  it('allows freely returning to any previously unlocked mission stage at any time', () => {
    let p = createInitialMissionProgression();
    p = recordCompletedAttempt(p, 'trainer', softLanding);
    p = selectMissionStage(p, 'earth_control');
    p = recordCompletedAttempt(p, 'earth_control', outOfBounds);
    p = selectMissionStage(p, 'autopilot');
    expect(p.currentStage).toBe('autopilot');

    // Return to trainer
    p = selectMissionStage(p, 'trainer');
    expect(p.currentStage).toBe('trainer');
    expect(p.unlockedStages).toEqual(['trainer', 'earth_control', 'autopilot']);

    // Switch back to earth_control and autopilot
    p = selectMissionStage(p, 'earth_control');
    expect(p.currentStage).toBe('earth_control');
    p = selectMissionStage(p, 'autopilot');
    expect(p.currentStage).toBe('autopilot');
  });
});
