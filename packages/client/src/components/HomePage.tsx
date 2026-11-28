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
              Лигу можно свободно переключить в любой момент полёта или разработки Автопилота.
            </p>
          </div>

          <LeagueSelectionCards
            selectedLeague={craft.league}
            onSelectLeague={onSelectLeague}
          />

          <div className="craft-preview-strip" aria-label="Сводка Конфигурации аппарата">
            <span>
              <strong>Конфигурация аппарата ({descriptor.name}):</strong> сухая масса{' '}
              {craft.dryMassKg} кг · топливо {craft.initialFuelKg} кг (Резерв возврата{' '}
              {craft.returnReserveFuelKg} кг) · F_max {craft.maxThrustN} Н · порог ≤{' '}
              {craft.softLandingMaxSpeedMs} м/с
              {craft.maxThrustRateNPerS !== null
                ? ` · набор/сброс ±${craft.maxThrustRateNPerS} Н/с · мин. тяга ${craft.minThrottlePercent}%`
                : ''}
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
