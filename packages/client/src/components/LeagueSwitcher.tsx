import { LEAGUES, LEAGUE_DESCRIPTORS, type League } from '@moonlander/shared';

interface LeagueSwitcherProps {
  readonly selectedLeague: League;
  readonly onSelectLeague: (league: League) => void;
}

export function LeagueSelectionCards({ selectedLeague, onSelectLeague }: LeagueSwitcherProps) {
  return (
    <div className="league-cards-grid" role="group" aria-label="Выбор соревновательной лиги">
      {LEAGUES.map((leagueId) => {
        const descriptor = LEAGUE_DESCRIPTORS[leagueId];
        const active = selectedLeague === leagueId;
        return (
          <button
            key={leagueId}
            type="button"
            className={`league-card ${active ? 'league-card--active' : ''}`}
            aria-pressed={active}
            onClick={() => onSelectLeague(leagueId)}
          >
            <div className="league-card-header">
              <span className="league-card-title">{descriptor.name}</span>
              <span className="league-card-limit tabular-nums">
                v<sub>max</sub> ≤ {descriptor.softLandingMaxSpeedMs} м/с
              </span>
            </div>
            <div className="league-card-tagline">{descriptor.physicsTagline}</div>
            <p className="league-card-desc">{descriptor.description}</p>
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
            <span>{descriptor.name}</span>
            <span className="league-pill-limit">≤{descriptor.softLandingMaxSpeedMs}</span>
          </button>
        );
      })}
    </div>
  );
}
