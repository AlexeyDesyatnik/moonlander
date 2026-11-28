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
            <span className="badge badge--amber">Этап миссии: Тренажёр</span>
          </div>
          <h2>Свободный полёт</h2>
          <p>
            Попробуйте посадить Посадочный модуль вручную в реальном времени без задержки сигнала.
            Управляйте тягой двигателя от 0 до 100%, следите за высотой, Скоростью спуска и
            расходом топлива. Для Мягкой посадки коснитесь поверхности со Скоростью спуска не выше
            5 м/с.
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
