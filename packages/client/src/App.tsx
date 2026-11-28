import { useCallback, useMemo, useState } from 'react';
import {
  createInitialMissionProgression,
  generateCraftConfig,
  getNominalInitialConditions,
  recordCompletedAttempt,
  selectMissionStage,
  skipTrainerToEarthControl,
  type FlightOutcome,
  type League,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';
import { AutopilotStagePage } from './components/AutopilotStagePage.js';
import { EarthControlFlightPage } from './components/EarthControlFlightPage.js';
import { HomePage } from './components/HomePage.js';
import { TrainerFlightPage } from './components/TrainerFlightPage.js';

type Screen = 'home' | 'free-flight';

function createFreeFlightSessionSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint32Array(2);
    crypto.getRandomValues(bytes);
    return `free-flight-${bytes[0]!.toString(16)}-${bytes[1]!.toString(16)}`;
  }
  return 'free-flight-default';
}

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [sessionSeed] = useState<string>(() => createFreeFlightSessionSeed());
  const [selectedLeague, setSelectedLeague] = useState<League>('cadets');
  const [progression, setProgression] = useState<MissionProgression>(() =>
    createInitialMissionProgression(),
  );

  const craft = useMemo(
    () => generateCraftConfig(sessionSeed, selectedLeague),
    [sessionSeed, selectedLeague],
  );
  const initialConditions = useMemo(
    () => getNominalInitialConditions(selectedLeague),
    [selectedLeague],
  );

  const handleSelectStage = useCallback((stage: MissionStage) => {
    setProgression((prev) => selectMissionStage(prev, stage));
  }, []);

  const handleTrainerAttemptCompleted = useCallback((outcome: FlightOutcome) => {
    setProgression((prev) => recordCompletedAttempt(prev, 'trainer', outcome));
  }, []);

  const handleEarthControlAttemptCompleted = useCallback((outcome: FlightOutcome) => {
    setProgression((prev) => recordCompletedAttempt(prev, 'earth_control', outcome));
  }, []);

  const handleSkipTrainer = useCallback(() => {
    setProgression((prev) => skipTrainerToEarthControl(prev));
  }, []);

  if (screen === 'free-flight') {
    if (progression.currentStage === 'earth_control') {
      return (
        <EarthControlFlightPage
          key={`earth-${selectedLeague}`}
          craft={craft}
          initialConditions={initialConditions}
          progression={progression}
          onSelectLeague={setSelectedLeague}
          onSelectStage={handleSelectStage}
          onAttemptCompleted={handleEarthControlAttemptCompleted}
          onExitToHome={() => setScreen('home')}
        />
      );
    }

    if (progression.currentStage === 'autopilot') {
      return (
        <AutopilotStagePage
          key={`autopilot-${selectedLeague}`}
          craft={craft}
          progression={progression}
          onSelectLeague={setSelectedLeague}
          onSelectStage={handleSelectStage}
          onExitToHome={() => setScreen('home')}
        />
      );
    }

    return (
      <TrainerFlightPage
        key={`trainer-${selectedLeague}`}
        craft={craft}
        initialConditions={initialConditions}
        progression={progression}
        onSelectLeague={setSelectedLeague}
        onSelectStage={handleSelectStage}
        onAttemptCompleted={handleTrainerAttemptCompleted}
        onSkipTrainer={handleSkipTrainer}
        onExitToHome={() => setScreen('home')}
      />
    );
  }

  return (
    <HomePage
      craft={craft}
      onSelectLeague={setSelectedLeague}
      onStartFreeFlight={() => setScreen('free-flight')}
    />
  );
}
