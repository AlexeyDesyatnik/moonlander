import { LEAGUE_DESCRIPTORS, type CraftConfig, type League } from '@moonlander/shared';
import { LeagueSelectionCards } from './LeagueSwitcher.js';

interface HomePageProps {
  readonly craft: CraftConfig;
  readonly onSelectLeague: (league: League) => void;
  readonly onStartFreeFlight: () => void;
}

export function HomePage({
  craft,
  onSelectLeague,
  onStartFreeFlight,
}: HomePageProps) {
  const descriptor = LEAGUE_DESCRIPTORS[craft.league];

  return (
    <main className="home-page">
      <section className="home-card">
        <div className="brand-eyebrow">Предметная неделя физики и информатики</div>
        <h1 className="home-title">Moonlander</h1>
        <p className="home-subtitle">
          Образовательная симуляция вертикальной посадки Посадочного модуля на поверхность Луны: от
          ручного пилотирования к бортовому автопилоту.
        </p>

        <div className="mode-panel">
          <div className="badge-row">
            <span className="badge badge--cyan">Внеконкурсный режим</span>
            <span className="badge">Лига: {descriptor.name}</span>
            <span className="badge badge--amber">
              Тренажёр → Управление с Земли → Автопилот
            </span>
          </div>

          <div>
            <h2>Выберите соревновательную Лигу</h2>
            <p className="league-section-hint">
              Конфигурация Посадочного модуля едина во всех трёх Лигах — переключайте Лигу в любой
              момент, чтобы сравнить управление одним и тем же аппаратом при росте реализма физики.
            </p>
          </div>

          <LeagueSelectionCards
            selectedLeague={craft.league}
            onSelectLeague={onSelectLeague}
          />

          <div className="craft-preview-strip" aria-label="Сводка Конфигурации аппарата">
            <span>
              <strong>Ваш Посадочный модуль (един для всех Лиг):</strong> сухая масса{' '}
              {craft.dryMassKg} кг · топливо {craft.initialFuelKg} кг (Резерв возврата{' '}
              {craft.returnReserveFuelKg} кг) · F_max {craft.maxThrustN} Н · порог в «
              {descriptor.name}» ≤ {craft.softLandingMaxSpeedMs} м/с
              {craft.maxThrustRateNPerS !== null
                ? ` · набор/сброс ±${craft.maxThrustRateNPerS} Н/с · мин. тяга ${craft.minThrottlePercent}%`
                : ' · отклик тяги мгновенный'}
            </span>
          </div>

          <div>
            <button type="button" className="btn btn--primary" onClick={onStartFreeFlight}>
              Запустить «Свободный полёт» ({descriptor.name})
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
