import { LEAGUES, LEAGUE_DESCRIPTORS, type League } from '@moonlander/shared';

interface LeagueSwitcherProps {
  readonly selectedLeague: League;
  readonly onSelectLeague: (league: League) => void;
}

export function LeagueSelectionList({ selectedLeague, onSelectLeague }: LeagueSwitcherProps) {
  return (
    <div className="league-selection" role="group" aria-label="Выбор соревновательной лиги">
      <span className="league-selection-limit-heading">Предел скорости касания</span>
      {LEAGUES.map((leagueId) => {
        const descriptor = LEAGUE_DESCRIPTORS[leagueId];
        const active = selectedLeague === leagueId;
        return (
          <button
            key={leagueId}
            type="button"
            className="league-option"
            aria-pressed={active}
            onClick={() => onSelectLeague(leagueId)}
          >
            <span>{descriptor.name}</span>
            <span className="league-option-limit tabular-nums">
              ≤ {descriptor.softLandingMaxSpeedMs} м/с
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function LeagueTopbarSwitch({ selectedLeague, onSelectLeague }: LeagueSwitcherProps) {
  return (
    <div className="league-pill-group" role="group" aria-label="Переключение лиги">
      <span className="league-pill-prefix">Лига:</span>
      {LEAGUES.map((leagueId) => {
        const descriptor = LEAGUE_DESCRIPTORS[leagueId];
        const active = selectedLeague === leagueId;
        return (
          <button
            key={leagueId}
            type="button"
            className={`league-pill-btn ${active ? 'league-pill-btn--active' : ''}`}
            aria-pressed={active}
            title={`${descriptor.name}: ${descriptor.description}`}
            onClick={() => onSelectLeague(leagueId)}
          >
            {descriptor.name}
          </button>
        );
      })}
    </div>
  );
}
