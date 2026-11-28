import type { CraftConfig, League } from '@moonlander/shared';

const LEAGUE_LABELS: Record<League, string> = {
  cadets: 'Курсанты',
  engineers: 'Инженеры',
  testers: 'Испытатели',
};

interface CraftPassportCardProps {
  readonly craft: CraftConfig;
}

export function CraftPassportCard({ craft }: CraftPassportCardProps) {
  const totalStartMassKg = craft.dryMassKg + craft.initialFuelKg;
  const maxBurnRateKgPerS = craft.maxThrustN * craft.specificFuelConsumptionKgPerNs;

  return (
    <section className="panel" aria-label="Паспорт Посадочного модуля">
      <h2 className="panel-title">Паспорт Посадочного модуля (СИ)</h2>
      <dl className="passport-list">
        <dt>Лига</dt>
        <dd>{LEAGUE_LABELS[craft.league]}</dd>

        <dt>Сухая масса</dt>
        <dd>{craft.dryMassKg.toFixed(0)} кг</dd>

        <dt>Запас топлива</dt>
        <dd>{craft.initialFuelKg.toFixed(0)} кг</dd>

        <dt>Полная стартовая масса</dt>
        <dd>{totalStartMassKg.toFixed(0)} кг</dd>

        <dt>Максимальная тяга (F_max)</dt>
        <dd>{craft.maxThrustN.toFixed(0)} Н</dd>

        <dt>Удельный расход топлива</dt>
        <dd>{craft.specificFuelConsumptionKgPerNs.toFixed(4)} кг/(Н·с)</dd>

        <dt>Расход при 100% тяге</dt>
        <dd>{maxBurnRateKgPerS.toFixed(1)} кг/с</dd>

        <dt>Ускорение Луны (g)</dt>
        <dd>{craft.gravityMs2.toFixed(2)} м/с²</dd>

        <dt>Порог Мягкой посадки</dt>
        <dd>≤ {craft.softLandingMaxSpeedMs.toFixed(1)} м/с</dd>

        <dt>Резерв возврата</dt>
        <dd>{craft.returnReserveFuelKg.toFixed(0)} кг</dd>
      </dl>
      <p className="passport-note">
        В Лиге «Курсанты» инерционная масса в расчёте ускорения постоянна и равна полной стартовой
        массе, отклик тяги мгновенный. Скорость спуска положительна при движении вниз к Луне.
      </p>
    </section>
  );
}
