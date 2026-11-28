import { LEAGUE_DESCRIPTORS, type CraftConfig } from '@moonlander/shared';

interface CraftPassportCardProps {
  readonly craft: CraftConfig;
  readonly currentFuelKg?: number;
}

export function CraftPassportCard({ craft, currentFuelKg }: CraftPassportCardProps) {
  const descriptor = LEAGUE_DESCRIPTORS[craft.league];
  const totalStartMassKg = craft.dryMassKg + craft.initialFuelKg;
  const currentMassKg =
    currentFuelKg !== undefined ? craft.dryMassKg + currentFuelKg : totalStartMassKg;
  const maxBurnRateKgPerS = craft.maxThrustN * craft.specificFuelConsumptionKgPerNs;
  const minOperatingThrustN = (craft.minThrottlePercent / 100) * craft.maxThrustN;

  return (
    <section className="panel" aria-label="Паспорт Посадочного модуля">
      <h2 className="panel-title">Паспорт Посадочного модуля (СИ)</h2>
      <dl className="passport-list">
        <dt>Лига</dt>
        <dd>{descriptor.name}</dd>

        <dt>Сухая масса (m_dry)</dt>
        <dd>{craft.dryMassKg.toFixed(0)} кг</dd>

        <dt>Запас топлива (m_fuel_0)</dt>
        <dd>{craft.initialFuelKg.toFixed(0)} кг</dd>

        <dt>Стартовая масса (m_0)</dt>
        <dd>{totalStartMassKg.toFixed(0)} кг</dd>

        {craft.league === 'testers' && currentFuelKg !== undefined && (
          <>
            <dt>Текущая масса (m)</dt>
            <dd>{currentMassKg.toFixed(1)} кг</dd>
          </>
        )}

        <dt>Макс. тяга (F_max)</dt>
        <dd>{craft.maxThrustN.toFixed(0)} Н</dd>

        <dt>Удельный расход (k)</dt>
        <dd>{craft.specificFuelConsumptionKgPerNs.toFixed(4)} кг/(Н·с)</dd>

        <dt>Расход при 100% тяге</dt>
        <dd>{maxBurnRateKgPerS.toFixed(1)} кг/с</dd>

        <dt>Скорость изм. тяги (dF/dt)</dt>
        <dd>
          {craft.maxThrustRateNPerS !== null
            ? `±${craft.maxThrustRateNPerS.toFixed(0)} Н/с`
            : 'Мгновенно'}
        </dd>

        {craft.minThrottlePercent > 0 && (
          <>
            <dt>Мин. дроссель (u_min)</dt>
            <dd>
              {craft.minThrottlePercent.toFixed(0)}% ({minOperatingThrustN.toFixed(0)} Н)
            </dd>
          </>
        )}

        <dt>Ускорение Луны (g)</dt>
        <dd>{craft.gravityMs2.toFixed(2)} м/с²</dd>

        <dt>Порог посадки (v_max)</dt>
        <dd>≤ {craft.softLandingMaxSpeedMs.toFixed(1)} м/с</dd>

        <dt>Резерв возврата (m_res)</dt>
        <dd>{craft.returnReserveFuelKg.toFixed(0)} кг</dd>
      </dl>
      <p className="passport-note">
        {descriptor.description}{' '}
        {craft.minThrottlePercent > 0
          ? `Команда 0% плавно выключает двигатель, ненулевая ниже ${craft.minThrottlePercent}% приводится к ${craft.minThrottlePercent}%.`
          : 'Скорость спуска положительна вниз к Луне.'}
      </p>
    </section>
  );
}
