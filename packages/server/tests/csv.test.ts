import type { LeagueLeaderboards, LeaderboardEntry } from '@moonlander/shared';
import { describe, expect, it } from 'vitest';
import { formatLeaderboardCsv } from '../src/csv.js';

function makeEntry(overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry {
  return {
    place: 1,
    teamId: 1,
    teamName: 'Восток',
    sessionId: 1,
    sessionCode: 'ABC123',
    sessionTitle: '8Б физика',
    league: 'cadets',
    victoryRank: 'return_to_earth',
    efficiencyPercent: 98.5,
    totalFuelBurnedKg: 412.3,
    averageRemainingFuelKg: 587.7,
    elapsedTimeS: 125.4,
    submittedAtIso: '2026-10-21T09:04:00.000Z',
    ...overrides,
  };
}

function makeLeagues(cadets: readonly LeaderboardEntry[]): LeagueLeaderboards {
  return {
    cadets,
    engineers: [],
    testers: [],
  };
}

describe('formatLeaderboardCsv', () => {
  it('neutralizes formula-triggering prefixes (=, +, -, @, tab, CR) in text columns while preserving numeric columns', () => {
    const csv = formatLeaderboardCsv(
      makeLeagues([
        makeEntry({
          place: 1,
          teamName: '=SUM(A1:A2)',
          sessionTitle: '+1+2',
          efficiencyPercent: 100,
          totalFuelBurnedKg: 250.5,
          averageRemainingFuelKg: -1.5,
          elapsedTimeS: 42.0,
        }),
        makeEntry({
          place: 2,
          teamName: '-2+3',
          sessionTitle: '@HYPERLINK("https://example.com","go")',
        }),
        makeEntry({
          place: 3,
          teamName: '\t=cmd',
          sessionTitle: '\r=1+1',
        }),
      ]),
    );

    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[1]).toBe(
      "Курсанты,1,'=SUM(A1:A2),'+1+2,ABC123,Посадка с возвратом,100.00,250.5,-1.5,42.0,2026-10-21T09:04:00.000Z",
    );
    expect(lines[2]).toBe(
      `Курсанты,2,'-2+3,"'@HYPERLINK(""https://example.com"",""go"")",ABC123,Посадка с возвратом,98.50,412.3,587.7,125.4,2026-10-21T09:04:00.000Z`,
    );
    // Row 3 contains an embedded CR inside a quoted cell, so check the raw tail directly.
    expect(csv).toContain(
      `Курсанты,3,'\t=cmd,"'\r=1+1",ABC123,Посадка с возвратом,98.50,412.3,587.7,125.4,2026-10-21T09:04:00.000Z`,
    );
  });

  it('leaves safe text values without leading formula triggers untouched', () => {
    const csv = formatLeaderboardCsv(
      makeLeagues([
        makeEntry({
          teamName: 'Команда "Восток", 8Б',
          sessionTitle: '8Б, "физика"',
        }),
      ]),
    );

    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[1]).toBe(
      'Курсанты,1,"Команда ""Восток"", 8Б","8Б, ""физика""",ABC123,Посадка с возвратом,98.50,412.3,587.7,125.4,2026-10-21T09:04:00.000Z',
    );
  });
});
