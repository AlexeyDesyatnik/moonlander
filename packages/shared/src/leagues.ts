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

export const LEAGUE_DESCRIPTORS: Readonly<Record<League, LeagueDescriptor>> = {
  cadets: {
    id: 'cadets',
    name: 'Курсанты',
    softLandingMaxSpeedMs: CADET_SOFT_LANDING_SPEED_MS,
    physicsTagline: 'Постоянная масса · мгновенная тяга · допуск ≤ 5 м/с',
    description:
      'Постоянная инерционная масса в расчёте ускорения, мгновенный отклик двигателя 0–100%, мягкий допуск скорости касания до 5 м/с и комфортный запас топлива.',
  },
  engineers: {
    id: 'engineers',
    name: 'Инженеры',
    softLandingMaxSpeedMs: ENGINEER_SOFT_LANDING_SPEED_MS,
    physicsTagline: 'Постоянная масса · точный тормозной путь · допуск ≤ 2 м/с',
    description:
      'Постоянная масса в динамике (формула равноускоренного тормозного пути выполняется точно), мгновенный отклик тяги, строгий допуск касания до 2 м/с и плотный топливный бюджет под одноимпульсное торможение.',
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
