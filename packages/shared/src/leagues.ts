import {
  CADET_SOFT_LANDING_SPEED_MS,
  ENGINEER_SOFT_LANDING_SPEED_MS,
  TESTER_SOFT_LANDING_SPEED_MS,
} from './constants.js';
import type { League } from './types.js';

export const LEAGUES: readonly League[] = ['cadets', 'engineers', 'testers'];

export interface LeagueDescriptor {
  readonly id: League;
  readonly name: string;
  readonly softLandingMaxSpeedMs: number;
  readonly physicsTagline: string;
  readonly description: string;
}

const CONSTANT_MASS_TAGLINE = 'Постоянная масса · мгновенная тяга';
const CONSTANT_MASS_DESCRIPTION = 'В расчёте движения масса постоянна, тяга меняется мгновенно.';

export const LEAGUE_DESCRIPTORS: Readonly<Record<League, LeagueDescriptor>> = {
  cadets: {
    id: 'cadets',
    name: 'Курсанты',
    softLandingMaxSpeedMs: CADET_SOFT_LANDING_SPEED_MS,
    physicsTagline: `${CONSTANT_MASS_TAGLINE} · допуск ≤ ${CADET_SOFT_LANDING_SPEED_MS} м/с`,
    description: `${CONSTANT_MASS_DESCRIPTION} Допустимая скорость касания — до ${CADET_SOFT_LANDING_SPEED_MS} м/с.`,
  },
  engineers: {
    id: 'engineers',
    name: 'Пилоты',
    softLandingMaxSpeedMs: ENGINEER_SOFT_LANDING_SPEED_MS,
    physicsTagline: `${CONSTANT_MASS_TAGLINE} · допуск ≤ ${ENGINEER_SOFT_LANDING_SPEED_MS} м/с`,
    description:
      `${CONSTANT_MASS_DESCRIPTION} Строгий допуск по скорости касания — до ${ENGINEER_SOFT_LANDING_SPEED_MS} м/с. ` +
      'Своевременное одноимпульсное торможение помогает сохранить резерв возврата.',
  },
  testers: {
    id: 'testers',
    name: 'Испытатели',
    softLandingMaxSpeedMs: TESTER_SOFT_LANDING_SPEED_MS,
    physicsTagline: 'Переменная масса · инерция и порог тяги · допуск ≤ 1 м/с',
    description:
      'Переменная масса по мере выгорания топлива (рост ускорения), конечная скорость набора и сброса тяги, минимальный порог дросселирования включённого двигателя и жёсткий допуск касания до 1 м/с.',
  },
};
