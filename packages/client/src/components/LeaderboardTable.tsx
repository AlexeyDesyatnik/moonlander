import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  VICTORY_RANK_LABELS,
  formatElapsedDuration,
  type LeaderboardEntry,
  type League,
  type LeagueLeaderboards,
} from '@moonlander/shared';

interface LeagueCountTabsProps {
  readonly selectedLeague: League;
  readonly leagues: LeagueLeaderboards | null | undefined;
  readonly onSelectLeague: (league: League) => void;
  readonly ariaLabel?: string;
  readonly showSpeedLimit?: boolean;
}

export function LeagueCountTabs({
  selectedLeague,
  leagues,
  onSelectLeague,
  ariaLabel = 'Выбор Лиги',
  showSpeedLimit = true,
}: LeagueCountTabsProps) {
  return (
    <div className="lb-league-tabs" role="tablist" aria-label={ariaLabel}>
      {LEAGUES.map((leagueId) => {
        const descriptor = LEAGUE_DESCRIPTORS[leagueId];
        const active = selectedLeague === leagueId;
        const count = leagues ? leagues[leagueId].length : 0;
        return (
          <button
            key={leagueId}
            type="button"
            role="tab"
            aria-selected={active}
            className={`lb-league-tab ${active ? 'lb-league-tab--active' : ''}`}
            onClick={() => onSelectLeague(leagueId)}
          >
            <span>{descriptor.name}</span>
            <span className="league-pill-limit">
              {showSpeedLimit ? `≤${descriptor.softLandingMaxSpeedMs} м/с · ${count}` : count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface LeaderboardTableProps {
  readonly entries: readonly LeaderboardEntry[];
  readonly league: League;
  readonly showSessionColumn?: boolean;
  readonly highlightTeamId?: number;
  readonly variant?: 'default' | 'projector';
  readonly emptyMessage?: string;
}

export function LeaderboardTable({
  entries,
  league,
  showSessionColumn = false,
  highlightTeamId,
  variant = 'default',
  emptyMessage,
}: LeaderboardTableProps) {
  const leagueName = LEAGUE_DESCRIPTORS[league].name;

  if (entries.length === 0) {
    return (
      <div className={`lb-empty ${variant === 'projector' ? 'lb-empty--projector' : ''}`}>
        {emptyMessage ??
          `В Лиге «${leagueName}» пока нет Команд, завершивших Испытательную серию.`}
      </div>
    );
  }

  return (
    <div className="ts-table-wrap">
      <table
        className={`session-table leaderboard-table ${
          variant === 'projector' ? 'leaderboard-table--projector' : ''
        }`}
      >
        <thead>
          <tr>
            <th>Место</th>
            <th>Команда</th>
            {showSessionColumn && <th>Сессия урока</th>}
            <th>Ранг победы</th>
            <th>КПД посадки</th>
            <th>Расход / Остаток</th>
            <th>Время от входа</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const isHighlighted = highlightTeamId !== undefined && entry.teamId === highlightTeamId;
            const podiumClass =
              entry.place === 1
                ? 'place-badge--gold'
                : entry.place === 2
                  ? 'place-badge--silver'
                  : entry.place === 3
                    ? 'place-badge--bronze'
                    : '';
            return (
              <tr
                key={`${entry.league}-${entry.teamId}`}
                className={isHighlighted ? 'leaderboard-row--self' : undefined}
              >
                <td>
                  <span className={`place-badge ${podiumClass}`}>{entry.place}</span>
                </td>
                <td className="lb-team-name">
                  {entry.teamName}
                  {isHighlighted && <span className="badge badge--cyan lb-self-tag">Вы</span>}
                </td>
                {showSessionColumn && (
                  <td className="lb-session-cell">
                    <span>{entry.sessionTitle}</span>{' '}
                    <code className="lb-session-code">{entry.sessionCode}</code>
                  </td>
                )}
                <td>
                  <span
                    className={`badge ${
                      entry.victoryRank === 'return_to_earth' ? 'badge--green' : 'badge--amber'
                    }`}
                  >
                    {VICTORY_RANK_LABELS[entry.victoryRank]}
                  </span>
                </td>
                <td className="lb-mono lb-eff">{entry.efficiencyPercent.toFixed(2)}%</td>
                <td className="lb-mono">
                  {entry.totalFuelBurnedKg.toFixed(1)} кг /{' '}
                  {entry.averageRemainingFuelKg.toFixed(1)} кг
                </td>
                <td className="lb-mono">{formatElapsedDuration(entry.elapsedTimeS)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
