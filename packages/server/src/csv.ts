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

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Escapes a single CSV field per RFC 4180 (quoting cells with commas, quotes, or newlines). */
export function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Escapes a text CSV cell per RFC 4180 while neutralizing spreadsheet formula injection
 * (`=`, `+`, `-`, `@`, tab, CR prefixes in Excel / LibreOffice).
 */
export function escapeCsvTextCell(value: string): string {
  const safe = CSV_FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return escapeCsvCell(safe);
}

/** Formats per-League leaderboard tables into a UTF-8 BOM CSV string ready for Excel/LibreOffice. */
export function formatLeaderboardCsv(leagues: LeagueLeaderboards): string {
  const lines: string[] = [CSV_HEADERS.map(escapeCsvTextCell).join(',')];

  for (const league of LEAGUES) {
    const leagueName = LEAGUE_DESCRIPTORS[league].name;
    for (const entry of leagues[league]) {
      const cells = [
        escapeCsvTextCell(leagueName),
        escapeCsvCell(String(entry.place)),
        escapeCsvTextCell(entry.teamName),
        escapeCsvTextCell(entry.sessionTitle),
        escapeCsvTextCell(entry.sessionCode),
        escapeCsvTextCell(VICTORY_RANK_LABELS[entry.victoryRank]),
        escapeCsvCell(entry.efficiencyPercent.toFixed(2)),
        escapeCsvCell(entry.totalFuelBurnedKg.toFixed(1)),
        escapeCsvCell(entry.averageRemainingFuelKg.toFixed(1)),
        escapeCsvCell(entry.elapsedTimeS.toFixed(1)),
        escapeCsvTextCell(entry.submittedAtIso),
      ];
      lines.push(cells.join(','));
    }
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
