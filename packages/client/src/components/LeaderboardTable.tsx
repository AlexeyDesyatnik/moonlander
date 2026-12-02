import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  MISSION_STAGE_LABELS,
  VICTORY_RANK_LABELS,
  formatElapsedDuration,
  type InProgressLeaderboardEntry,
  type LeaderboardEntry,
  type League,
  type LeagueLeaderboards,
  type MissionStage,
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
  ariaLabel = 'Выбор лиги',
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
          `В лиге «${leagueName}» пока нет команд, завершивших испытательную серию.`}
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
            const podiumRank =
              entry.place === 1 ? 1 : entry.place === 2 ? 2 : entry.place === 3 ? 3 : null;
            const podiumClass =
              podiumRank === 1
                ? 'place-badge--gold'
                : podiumRank === 2
                  ? 'place-badge--silver'
                  : podiumRank === 3
                    ? 'place-badge--bronze'
                    : '';
            const rowClasses = [
              podiumRank ? `leaderboard-row--podium-${podiumRank}` : '',
              isHighlighted ? 'leaderboard-row--self' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <tr
                key={`${entry.league}-${entry.teamId}`}
                className={rowClasses || undefined}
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

const STAGE_BADGE_CLASS: Readonly<Record<MissionStage, string>> = {
  autopilot: 'badge--cyan',
  earth_control: 'badge--amber',
  trainer: '',
};

interface InProgressLeaderboardTableProps {
  readonly entries: readonly InProgressLeaderboardEntry[];
  readonly showSessionColumn?: boolean;
  readonly highlightTeamId?: number;
  readonly variant?: 'default' | 'projector';
}

export function InProgressLeaderboardTable({
  entries,
  showSessionColumn = false,
  highlightTeamId,
  variant = 'default',
}: InProgressLeaderboardTableProps) {
  if (entries.length === 0) {
    return null;
  }

  return (
    <section
      className={`lb-in-progress ${variant === 'projector' ? 'lb-in-progress--projector' : ''}`}
      aria-label="Команды в процессе прохождения"
    >
      <div className="lb-in-progress-header">
        <h2 className="lb-in-progress-title">
          В процессе <span className="badge">{entries.length}</span>
        </h2>
      </div>

      <div className="ts-table-wrap">
        <table
          className={`session-table leaderboard-table leaderboard-table--in-progress ${
            variant === 'projector' ? 'leaderboard-table--projector' : ''
          }`}
        >
          <thead>
            <tr>
              <th>Место</th>
              <th>Команда</th>
              {showSessionColumn && <th>Сессия урока</th>}
              <th>Текущий этап</th>
              <th>КПД посадки</th>
              <th>Расход / Остаток</th>
              <th>Время от входа</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const isHighlighted =
                highlightTeamId !== undefined && entry.teamId === highlightTeamId;
              return (
                <tr
                  key={`in-progress-${entry.teamId}`}
                  className={isHighlighted ? 'leaderboard-row--self' : undefined}
                >
                  <td>
                    <span className="place-badge place-badge--muted">—</span>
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
                    <div className="lb-stage-cell">
                      <span className={`badge ${STAGE_BADGE_CLASS[entry.currentStage]}`}>
                        {MISSION_STAGE_LABELS[entry.currentStage]}
                      </span>
                      <span className="lb-in-progress-league">
                        {LEAGUE_DESCRIPTORS[entry.selectedLeague].name}
                      </span>
                    </div>
                  </td>
                  <td className="lb-mono lb-muted">—</td>
                  <td className="lb-mono lb-muted">—</td>
                  <td className="lb-mono lb-muted">—</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
