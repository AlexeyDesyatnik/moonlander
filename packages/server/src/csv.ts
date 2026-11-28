import {
  LEAGUES,
  LEAGUE_DESCRIPTORS,
  VICTORY_RANK_LABELS,
  type LeagueLeaderboards,
} from '@moonlander/shared';

const CSV_HEADERS = [
  'Лига',
  'Место',
  'Команда',
  'Сессия урока',
  'Код сессии',
  'Ранг победы',
  'КПД посадки (%)',
  'Расход топлива за серию (кг)',
  'Средний остаток топлива (кг)',
  'Время от входа (с)',
  'Время фиксации (UTC)',
];

/** Escapes a single CSV field per RFC 4180 (quoting cells with commas, quotes, or newlines). */
export function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Formats per-League leaderboard tables into a UTF-8 BOM CSV string ready for Excel/LibreOffice. */
export function formatLeaderboardCsv(leagues: LeagueLeaderboards): string {
  const lines: string[] = [CSV_HEADERS.map(escapeCsvCell).join(',')];

  for (const league of LEAGUES) {
    const leagueName = LEAGUE_DESCRIPTORS[league].name;
    for (const entry of leagues[league]) {
      const cells = [
        leagueName,
        String(entry.place),
        entry.teamName,
        entry.sessionTitle,
        entry.sessionCode,
        VICTORY_RANK_LABELS[entry.victoryRank],
        entry.efficiencyPercent.toFixed(2),
        entry.totalFuelBurnedKg.toFixed(1),
        entry.averageRemainingFuelKg.toFixed(1),
        entry.elapsedTimeS.toFixed(1),
        entry.submittedAtIso,
      ];
      lines.push(cells.map(escapeCsvCell).join(','));
    }
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
