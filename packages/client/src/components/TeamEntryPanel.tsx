import { useState, type FormEvent } from 'react';
import {
  LESSON_SESSION_CODE_LENGTH,
  TEAM_NAME_MAX_LENGTH,
  TEAM_PIN_LENGTH,
  type SessionTeamName,
  type TeamSessionPayload,
} from '@moonlander/shared';
import { joinTeam, listSessionTeams, recoverTeam } from '../api/lessonApi.js';

interface TeamEntryPanelProps {
  readonly onEntered: (payload: TeamSessionPayload, pin: string) => void;
}

type Tab = 'join' | 'recover';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос';
}

export function TeamEntryPanel({ onEntered }: TeamEntryPanelProps) {
  const [tab, setTab] = useState<Tab>('join');
  const [code, setCode] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teams, setTeams] = useState<readonly SessionTeamName[] | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function switchTab(next: Tab) {
    setTab(next);
    setError(null);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function handleJoin(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const response = await joinTeam(code, teamName);
      onEntered(response, response.pin);
    });
  }

  function handleLoadTeams(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const list = await listSessionTeams(code);
      setTeams(list);
      setSelectedTeamId(list[0]?.id ?? null);
      setPin('');
      if (list.length === 0) {
        setError('В этой сессии урока ещё нет команд');
      }
    });
  }

  function handleRecover(event: FormEvent) {
    event.preventDefault();
    if (selectedTeamId === null) {
      return;
    }
    void run(async () => {
      const response = await recoverTeam(code, selectedTeamId, pin);
      onEntered(response, pin);
    });
  }

  function handleCodeChange(value: string) {
    setCode(value.toUpperCase());
    setTeams(null);
    setSelectedTeamId(null);
  }

  return (
    <section className="team-entry" aria-label="Вход команды в сессию урока">
      <div className="team-entry-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'join'}
          className={`team-entry-tab ${tab === 'join' ? 'team-entry-tab--active' : ''}`}
          onClick={() => switchTab('join')}
        >
          Войти в сессию урока
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'recover'}
          className={`team-entry-tab ${tab === 'recover' ? 'team-entry-tab--active' : ''}`}
          onClick={() => switchTab('recover')}
        >
          Восстановить по ПИН-коду
        </button>
      </div>

      {tab === 'join' ? (
        <form className="team-entry-form" onSubmit={handleJoin}>
          <label className="field">
            <span className="field-label">Код сессии урока</span>
            <input
              className="text-input text-input--code"
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              maxLength={LESSON_SESSION_CODE_LENGTH}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="K7M2QX"
              required
            />
          </label>
          <label className="field field--grow">
            <span className="field-label">Название команды</span>
            <input
              className="text-input"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              maxLength={TEAM_NAME_MAX_LENGTH}
              autoComplete="off"
              placeholder="Например, «Лунатики»"
              required
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            Войти
          </button>
        </form>
      ) : (
        <div className="team-entry-recover">
          <form className="team-entry-form" onSubmit={handleLoadTeams}>
            <label className="field">
              <span className="field-label">Код сессии урока</span>
              <input
                className="text-input text-input--code"
                value={code}
                onChange={(e) => handleCodeChange(e.target.value)}
                maxLength={LESSON_SESSION_CODE_LENGTH}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="K7M2QX"
                required
              />
            </label>
            <button type="submit" className="btn btn--secondary" disabled={busy}>
              Показать команды
            </button>
          </form>

          {teams !== null && teams.length > 0 && (
            <form className="team-entry-form" onSubmit={handleRecover}>
              <label className="field field--grow">
                <span className="field-label">Ваша команда</span>
                <select
                  className="text-input"
                  value={selectedTeamId ?? ''}
                  onChange={(e) => setSelectedTeamId(Number(e.target.value))}
                >
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">ПИН-код</span>
                <input
                  className="text-input text-input--code"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  maxLength={TEAM_PIN_LENGTH}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0000"
                  required
                />
              </label>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={busy || pin.length !== TEAM_PIN_LENGTH}
              >
                Восстановить
              </button>
            </form>
          )}
        </div>
      )}

      {error && (
        <div className="team-entry-error" role="alert">
          ⚠ {error}
        </div>
      )}
    </section>
  );
}
