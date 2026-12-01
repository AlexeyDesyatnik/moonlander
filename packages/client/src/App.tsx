import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeElapsedTimeS,
  createInitialMissionProgression,
  evaluateTestSeries,
  generateCraftConfig,
  generateTestSeries,
  getNominalInitialConditions,
  recordCompletedAttempt,
  resolveUpdatedBestResult,
  selectMissionStage,
  skipTrainerToEarthControl,
  type AutopilotProgram,
  type CraftConfig,
  type FlightOutcome,
  type League,
  type MissionProgression,
  type MissionStage,
  type TeamLeagueBestResult,
  type TeamSessionPayload,
  type TeamTestSeriesSubmissionResponse,
} from '@moonlander/shared';
import { ApiError, fetchTeamSession, submitTeamTestSeries } from './api/lessonApi.js';
import {
  initializeTeamSyncSession,
  type SyncStatus,
  type TeamSyncClient,
} from './api/teamSync.js';
import {
  clearStoredTeamSession,
  loadStoredTeamSession,
  storeTeamSession,
} from './api/teamSessionStorage.js';
import { SYNC_STATUS_LABELS } from './autopilot/draftSaveStatus.js';
import {
  clearAutopilotDrafts,
  FREE_FLIGHT_DRAFT_SCOPE,
  getDraftScopeKey,
  type DraftScope,
} from './autopilot/draftStorage.js';
import type { BlocklyWorkspaceState } from './autopilot/serializer.js';
import { AutopilotStagePage } from './components/AutopilotStagePage.js';
import { EarthControlFlightPage } from './components/EarthControlFlightPage.js';
import { HomePage, type HomeTeamInfo } from './components/HomePage.js';
import { LeaderboardPage } from './components/LeaderboardPage.js';
import { ProjectorPage } from './components/ProjectorPage.js';
import { TeacherPage } from './components/TeacherPage.js';
import { TrainerFlightPage } from './components/TrainerFlightPage.js';

type Screen = 'home' | 'flight';
type RestoreState = 'idle' | 'loading' | 'failed';

interface ActiveTeam extends HomeTeamInfo {
  readonly id: number;
  readonly token: string;
  readonly crafts: Readonly<Record<League, CraftConfig>>;
}

function createFreeFlightSessionSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint32Array(2);
    crypto.getRandomValues(bytes);
    return `free-flight-${bytes[0]!.toString(16)}-${bytes[1]!.toString(16)}`;
  }
  return 'free-flight-default';
}

export function App() {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/teacher') {
    return <TeacherPage />;
  }
  const projectorMatch = /^\/projector\/([^/]+)$/.exec(pathname);
  if (projectorMatch) {
    return <ProjectorPage sessionCode={decodeURIComponent(projectorMatch[1]!)} />;
  }
  if (pathname === '/leaderboard') {
    return <LeaderboardPage />;
  }
  return <MissionApp />;
}

function MissionApp() {
  const [screen, setScreen] = useState<Screen>('home');
  const [sessionSeed] = useState<string>(() => createFreeFlightSessionSeed());
  const [selectedLeague, setSelectedLeague] = useState<League>('cadets');
  const [previousLeague, setPreviousLeague] = useState<League | undefined>(undefined);
  const [progression, setProgression] = useState<MissionProgression>(() =>
    createInitialMissionProgression(),
  );

  const handleSelectLeague = useCallback((nextLeague: League) => {
    setSelectedLeague((prev) => {
      if (prev !== nextLeague) {
        setPreviousLeague(prev);
      }
      return nextLeague;
    });
  }, []);
  const [team, setTeam] = useState<ActiveTeam | null>(null);
  const [teamBestResults, setTeamBestResults] = useState<
    Readonly<Partial<Record<League, TeamLeagueBestResult>>>
  >({});
  const [freeFlightBestResults, setFreeFlightBestResults] = useState<
    Readonly<Partial<Record<League, TeamLeagueBestResult>>>
  >({});
  const [freeFlightSubmissions, setFreeFlightSubmissions] = useState<
    Readonly<Partial<Record<League, number>>>
  >({});
  const freeFlightStartMsRef = useRef<number>(Date.now());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('saved');
  const [oversizedDraftLeagues, setOversizedDraftLeagues] = useState<readonly League[]>([]);
  const [restoreState, setRestoreState] = useState<RestoreState>(() =>
    loadStoredTeamSession() ? 'loading' : 'idle',
  );
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const syncRef = useRef<TeamSyncClient | null>(null);
  const activeTeamScopeRef = useRef<DraftScope | null>(null);

  const activeDraftScope = useMemo<DraftScope>(
    () =>
      team
        ? { kind: 'team', sessionCode: team.sessionCode, teamId: team.id }
        : FREE_FLIGHT_DRAFT_SCOPE,
    [team],
  );

  const craft = useMemo(
    () => team?.crafts[selectedLeague] ?? generateCraftConfig(sessionSeed, selectedLeague),
    [team, sessionSeed, selectedLeague],
  );
  const initialConditions = useMemo(
    () => getNominalInitialConditions(selectedLeague),
    [selectedLeague],
  );

  const leaveTeam = useCallback(async (flushPending: boolean) => {
    const sync = syncRef.current;
    syncRef.current = null;
    const teamScope = activeTeamScopeRef.current;
    activeTeamScopeRef.current = null;
    if (sync) {
      if (flushPending) {
        await sync.flush().catch(() => undefined);
      }
      sync.dispose();
    }
    clearStoredTeamSession();
    if (teamScope) {
      clearAutopilotDrafts(teamScope, { preservePendingSync: true });
    }
    setTeam(null);
    setTeamBestResults({});
    setOversizedDraftLeagues([]);
    setProgression(createInitialMissionProgression());
    setSelectedLeague('cadets');
    setPreviousLeague(undefined);
    setScreen('home');
    setRestoreState('idle');
  }, []);

  const enterTeam = useCallback(
    (payload: TeamSessionPayload, pin: string) => {
      syncRef.current?.dispose();
      const { scope, sync, initialStatus } = initializeTeamSyncSession(
        payload,
        setSyncStatus,
        () => void leaveTeam(false),
        setOversizedDraftLeagues,
      );
      activeTeamScopeRef.current = scope;
      syncRef.current = sync;
      storeTeamSession({ token: payload.token, pin });
      setOversizedDraftLeagues([]);
      setSyncStatus(initialStatus);
      setProgression(payload.state.progression);
      setSelectedLeague(payload.state.selectedLeague);
      setTeamBestResults(payload.state.bestResults ?? {});
      setTeam({
        id: payload.team.id,
        token: payload.token,
        name: payload.team.name,
        pin,
        sessionCode: payload.session.code,
        sessionTitle: payload.session.title,
        crafts: payload.crafts,
      });
      setRestoreState('idle');
    },
    [leaveTeam],
  );

  // Resume the Team's session after a page reload / lost tab.
  useEffect(() => {
    const stored = loadStoredTeamSession();
    if (!stored) {
      return;
    }
    let cancelled = false;
    setRestoreState('loading');
    fetchTeamSession(stored.token)
      .then((payload) => {
        if (!cancelled) {
          enterTeam(payload, stored.pin);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          clearStoredTeamSession();
          setRestoreState('idle');
        } else {
          setRestoreState('failed');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enterTeam, restoreAttempt]);

  // Autosave mission progress and the selected League.
  useEffect(() => {
    syncRef.current?.queueProgress({ progression, selectedLeague });
  }, [progression, selectedLeague, team]);

  // Do not lose the last edits when the tab is closed.
  useEffect(() => {
    const handlePageHide = () => {
      void syncRef.current?.flush(true);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, []);

  const handleDraftSaved = useCallback(
    (
      league: League,
      program: AutopilotProgram,
      blocklyState: BlocklyWorkspaceState,
      localRevision?: string,
    ) => {
      syncRef.current?.queueDraft(league, { program, blocklyState }, localRevision);
    },
    [],
  );

  const handleSubmitTestSeries = useCallback(
    async (league: League, program: AutopilotProgram): Promise<TeamTestSeriesSubmissionResponse> => {
      if (team) {
        await syncRef.current?.flush().catch(() => undefined);
        try {
          const response = await submitTeamTestSeries(team.token, league, program);
          if (response.bestResult) {
            const nextBest = response.bestResult;
            setTeamBestResults((prev) => ({ ...prev, [league]: nextBest }));
          }
          return response;
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            void leaveTeam(false);
          }
          throw error;
        }
      }

      const localCraft = generateCraftConfig(sessionSeed, league);
      const scenarios = generateTestSeries(sessionSeed, league);
      const result = evaluateTestSeries(program, localCraft, scenarios);
      const submissionsCount = (freeFlightSubmissions[league] ?? 0) + 1;
      setFreeFlightSubmissions((prev) => ({ ...prev, [league]: submissionsCount }));

      const existingBest = freeFlightBestResults[league] ?? null;
      const nowMs = Date.now();
      const { isNewBest, bestResult } = resolveUpdatedBestResult(
        result,
        computeElapsedTimeS(freeFlightStartMsRef.current, nowMs),
        new Date(nowMs).toISOString(),
        existingBest,
      );
      if (isNewBest && bestResult) {
        setFreeFlightBestResults((prev) => ({ ...prev, [league]: bestResult }));
      }

      return {
        result,
        submissionsCount,
        isNewBest,
        bestResult,
      };
    },
    [team, sessionSeed, freeFlightSubmissions, freeFlightBestResults, leaveTeam],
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

  if (restoreState !== 'idle') {
    return (
      <main className="home-page">
        <section className="home-card">
          <h1 className="home-title">Moonlander</h1>
          {restoreState === 'loading' ? (
            <p className="home-subtitle">Восстанавливаем сеанс команды…</p>
          ) : (
            <>
              <p className="home-subtitle">
                Нет связи с сервером. Прогресс команды сохранён, попробуйте ещё раз.
              </p>
              <div className="badge-row">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setRestoreAttempt((n) => n + 1)}
                >
                  Повторить
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => void leaveTeam(false)}
                >
                  Выйти из команды
                </button>
              </div>
            </>
          )}
        </section>
      </main>
    );
  }

  const activeBestResults = team ? teamBestResults : freeFlightBestResults;
  const activeBestResult = activeBestResults[selectedLeague] ?? null;
  const modeLabel = team ? `Команда «${team.name}»` : undefined;
  const statusPill = team && screen === 'flight' ? (
    <span
      className={`team-status-pill team-status-pill--${syncStatus}`}
      role="status"
      title={`Сессия урока «${team.sessionTitle}» · ПИН-код: ${team.pin}`}
    >
      {SYNC_STATUS_LABELS[syncStatus]}
    </span>
  ) : null;

  if (screen === 'flight') {
    if (progression.currentStage === 'earth_control') {
      return (
        <EarthControlFlightPage
          key={`earth-${selectedLeague}`}
          craft={craft}
          initialConditions={initialConditions}
          progression={progression}
          modeLabel={modeLabel}
          syncStatusNode={statusPill}
          onSelectLeague={handleSelectLeague}
          onSelectStage={handleSelectStage}
          onAttemptCompleted={handleEarthControlAttemptCompleted}
          onExitToHome={() => setScreen('home')}
        />
      );
    }

    if (progression.currentStage === 'autopilot') {
      return (
        <AutopilotStagePage
          key={`autopilot-${getDraftScopeKey(activeDraftScope)}-${selectedLeague}`}
          craft={craft}
          progression={progression}
          modeLabel={modeLabel}
          syncStatusNode={statusPill}
          isFreeFlight={!team}
          draftScope={activeDraftScope}
          fallbackDraftLeague={previousLeague}
          syncWarning={
            team && oversizedDraftLeagues.includes(selectedLeague)
              ? 'Черновик автопилота слишком большой для сохранения на сервер. Уменьшите количество блоков в программе.'
              : null
          }
          sessionCode={team?.sessionCode}
          bestResult={activeBestResult}
          onSelectLeague={handleSelectLeague}
          onSelectStage={handleSelectStage}
          onDraftSaved={handleDraftSaved}
          onSubmitTestSeries={handleSubmitTestSeries}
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
        modeLabel={modeLabel}
        syncStatusNode={statusPill}
        onSelectLeague={handleSelectLeague}
        onSelectStage={handleSelectStage}
        onAttemptCompleted={handleTrainerAttemptCompleted}
        onSkipTrainer={handleSkipTrainer}
        onExitToHome={() => setScreen('home')}
      />
    );
  }

  return (
    <HomePage
      selectedLeague={selectedLeague}
      team={team}
      bestResult={activeBestResult}
      onSelectLeague={handleSelectLeague}
      onStartFlight={() => setScreen('flight')}
      onTeamEntered={enterTeam}
      onTeamLogout={() => void leaveTeam(true)}
    />
  );
}
