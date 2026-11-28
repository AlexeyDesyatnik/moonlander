import { useState } from 'react';
import { HomePage } from './components/HomePage.js';
import { TrainerFlightPage } from './components/TrainerFlightPage.js';

type Screen = 'home' | 'free-flight-trainer';

export function App() {
  const [screen, setScreen] = useState<Screen>('home');

  if (screen === 'free-flight-trainer') {
    return <TrainerFlightPage onExitToHome={() => setScreen('home')} />;
  }

  return <HomePage onStartFreeFlight={() => setScreen('free-flight-trainer')} />;
}
