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
    <section className="panel" aria-label="Паспорт посадочного модуля">
      <div className="passport-header">
        <h2 className="panel-title">Паспорт посадочного модуля (СИ)</h2>
        <span className="passport-league-tag">{descriptor.name}</span>
      </div>

      <div className="passport-groups">
        <div className="passport-group">
          <div className="passport-group-title">Масса и топливо</div>
          <dl className="passport-list">
            <dt>
              Сухая масса (m<sub>сух</sub>)
            </dt>
            <dd>{craft.dryMassKg.toFixed(0)} кг</dd>

            <dt>
              Запас топлива (m<sub>топл</sub>)
            </dt>
            <dd>{craft.initialFuelKg.toFixed(0)} кг</dd>

            <dt>
              Стартовая масса (m<sub>0</sub>)
            </dt>
            <dd>{totalStartMassKg.toFixed(0)} кг</dd>

            {craft.league === 'testers' && currentFuelKg !== undefined && (
              <>
                <dt>Текущая масса (m)</dt>
                <dd>{currentMassKg.toFixed(1)} кг</dd>
              </>
            )}
          </dl>
        </div>

        <div className="passport-group">
          <div className="passport-group-title">Двигатель</div>
          <dl className="passport-list">
            <dt>
              Макс. тяга (F<sub>max</sub>)
            </dt>
            <dd>{craft.maxThrustN.toFixed(0)} Н</dd>

            <dt>Удельный расход (k)</dt>
            <dd>{craft.specificFuelConsumptionKgPerNs.toFixed(4)} кг/(Н·с)</dd>

            <dt>Расход при 100%</dt>
            <dd>{maxBurnRateKgPerS.toFixed(1)} кг/с</dd>

            <dt>Отклик тяги (dF/dt)</dt>
            <dd>
              {craft.maxThrustRateNPerS !== null
                ? `±${craft.maxThrustRateNPerS.toFixed(0)} Н/с`
                : 'Мгновенно'}
            </dd>

            {craft.minThrottlePercent > 0 && (
              <>
                <dt>
                  Мин. дроссель (u<sub>min</sub>)
                </dt>
                <dd>
                  {craft.minThrottlePercent.toFixed(0)}% ({minOperatingThrustN.toFixed(0)} Н)
                </dd>
              </>
            )}
          </dl>
        </div>

        <div className="passport-group">
          <div className="passport-group-title">Условия посадки</div>
          <dl className="passport-list">
            <dt>Ускорение Луны (g)</dt>
            <dd>{craft.gravityMs2.toFixed(2)} м/с²</dd>

            <dt>
              Порог посадки (v<sub>max</sub>)
            </dt>
            <dd>≤ {craft.softLandingMaxSpeedMs.toFixed(1)} м/с</dd>

            <dt>
              Резерв возврата (m<sub>рез</sub>)
            </dt>
            <dd>{craft.returnReserveFuelKg.toFixed(0)} кг</dd>
          </dl>
        </div>
      </div>

      <p className="passport-note">
        {descriptor.description}{' '}
        {craft.minThrottlePercent > 0
          ? `Команда 0% плавно выключает двигатель, ненулевая ниже ${craft.minThrottlePercent}% приводится к ${craft.minThrottlePercent}%.`
          : 'Скорость спуска положительна вниз к Луне.'}
      </p>
    </section>
  );
}
