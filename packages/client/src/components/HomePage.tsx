interface HomePageProps {
  readonly onStartFreeFlight: () => void;
}

export function HomePage({ onStartFreeFlight }: HomePageProps) {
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
            <span className="badge">Лига: Курсанты</span>
            <span className="badge badge--amber">
              Тренажёр → Управление с Земли → Автопилот
            </span>
          </div>
          <h2>Свободный полёт</h2>
          <p>
            Пройдите последовательные Этапы миссии: начните с ручного управления Посадочным модулем
            в Тренажёре без задержки сигнала, затем испытайте реальную задержку скорости света
            Земля ↔ Луна (~2.6 с) на этапе «Управление с Земли» и откройте этап «Автопилот». Для
            Мягкой посадки коснитесь поверхности со Скоростью спуска не выше 5 м/с.
          </p>
          <div>
            <button type="button" className="btn btn--primary" onClick={onStartFreeFlight}>
              Запустить «Свободный полёт»
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
