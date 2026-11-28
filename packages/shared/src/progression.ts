import {
  EARTH_CONTROL_UNLOCK_AUTOPILOT_AFTER_ATTEMPTS,
  TRAINER_SKIP_AFTER_ATTEMPTS,
} from './constants.js';
import type { FlightOutcome, MissionProgression, MissionStage } from './types.js';

export const MISSION_STAGE_LABELS: Readonly<Record<MissionStage, string>> = {
  trainer: 'Тренажёр',
  earth_control: 'Управление с Земли',
  autopilot: 'Автопилот',
};

const STAGE_ORDER: readonly MissionStage[] = ['trainer', 'earth_control', 'autopilot'];

function withUnlockedStage(
  unlockedStages: readonly MissionStage[],
  stage: MissionStage,
): readonly MissionStage[] {
  if (unlockedStages.includes(stage)) {
    return unlockedStages;
  }
  return STAGE_ORDER.filter((s) => s === stage || unlockedStages.includes(s));
}

export function createInitialMissionProgression(): MissionProgression {
  return {
    currentStage: 'trainer',
    unlockedStages: ['trainer'],
    trainerAttempts: 0,
    trainerSoftLandings: 0,
    trainerSkipped: false,
    earthControlAttempts: 0,
    earthControlSoftLandings: 0,
  };
}

export function isStageUnlocked(
  progression: MissionProgression,
  stage: MissionStage,
): boolean {
  return progression.unlockedStages.includes(stage);
}

export function canSkipTrainer(progression: MissionProgression): boolean {
  return (
    !isStageUnlocked(progression, 'earth_control') &&
    progression.trainerAttempts >= TRAINER_SKIP_AFTER_ATTEMPTS
  );
}

export function selectMissionStage(
  progression: MissionProgression,
  stage: MissionStage,
): MissionProgression {
  if (!isStageUnlocked(progression, stage)) {
    return progression;
  }
  return {
    ...progression,
    currentStage: stage,
  };
}

export function recordCompletedAttempt(
  progression: MissionProgression,
  stage: 'trainer' | 'earth_control',
  outcome: FlightOutcome,
): MissionProgression {
  if (outcome.kind === 'in_flight' || !isStageUnlocked(progression, stage)) {
    return progression;
  }

  if (stage === 'trainer') {
    const nextTrainerAttempts = progression.trainerAttempts + 1;
    const isSoftLanding = outcome.kind === 'soft_landing';
    const nextTrainerSoftLandings = progression.trainerSoftLandings + (isSoftLanding ? 1 : 0);
    const nextUnlocked = isSoftLanding
      ? withUnlockedStage(progression.unlockedStages, 'earth_control')
      : progression.unlockedStages;

    return {
      ...progression,
      unlockedStages: nextUnlocked,
      trainerAttempts: nextTrainerAttempts,
      trainerSoftLandings: nextTrainerSoftLandings,
    };
  }

  const nextEarthControlAttempts = progression.earthControlAttempts + 1;
  const isSoftLanding = outcome.kind === 'soft_landing';
  const nextEarthControlSoftLandings =
    progression.earthControlSoftLandings + (isSoftLanding ? 1 : 0);
  const nextUnlocked =
    nextEarthControlAttempts >= EARTH_CONTROL_UNLOCK_AUTOPILOT_AFTER_ATTEMPTS
      ? withUnlockedStage(progression.unlockedStages, 'autopilot')
      : progression.unlockedStages;

  return {
    ...progression,
    unlockedStages: nextUnlocked,
    earthControlAttempts: nextEarthControlAttempts,
    earthControlSoftLandings: nextEarthControlSoftLandings,
  };
}

export function skipTrainerToEarthControl(
  progression: MissionProgression,
): MissionProgression {
  if (!canSkipTrainer(progression)) {
    return progression;
  }

  return {
    ...progression,
    currentStage: 'earth_control',
    unlockedStages: withUnlockedStage(progression.unlockedStages, 'earth_control'),
    trainerSkipped: true,
  };
}
