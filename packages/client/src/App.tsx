import { useCallback, useState } from 'react';
import {
  createInitialMissionProgression,
  recordCompletedAttempt,
  selectMissionStage,
  skipTrainerToEarthControl,
  type FlightOutcome,
  type MissionProgression,
  type MissionStage,
} from '@moonlander/shared';
import { AutopilotStagePage } from './components/AutopilotStagePage.js';
import { EarthControlFlightPage } from './components/EarthControlFlightPage.js';
import { HomePage } from './components/HomePage.js';
import { TrainerFlightPage } from './components/TrainerFlightPage.js';

type Screen = 'home' | 'free-flight';

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [progression, setProgression] = useState<MissionProgression>(() =>
    createInitialMissionProgression(),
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
          progression={progression}
          onSelectStage={handleSelectStage}
          onAttemptCompleted={handleEarthControlAttemptCompleted}
          onExitToHome={() => setScreen('home')}
        />
      );
    }

    if (progression.currentStage === 'autopilot') {
      return (
        <AutopilotStagePage
          progression={progression}
          onSelectStage={handleSelectStage}
          onExitToHome={() => setScreen('home')}
        />
      );
    }

    return (
      <TrainerFlightPage
        progression={progression}
        onSelectStage={handleSelectStage}
        onAttemptCompleted={handleTrainerAttemptCompleted}
        onSkipTrainer={handleSkipTrainer}
        onExitToHome={() => setScreen('home')}
      />
    );
  }

  return <HomePage onStartFreeFlight={() => setScreen('free-flight')} />;
}
