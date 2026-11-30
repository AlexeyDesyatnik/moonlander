# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **School teams (primary):** Groups of students sharing a single classroom computer during a 40–60 minute physics or computer science lesson (or Physics & CS Subject Week), joining a teacher's lesson session by short code and PIN without creating accounts, or practicing individually in *Свободный полёт*.
- **Teachers:** Educators running competitive lessons via `/teacher` to create and manage lesson sessions, monitor progress, and project live standings (`/projector/:code`, `/leaderboard`).
- **Rollout scope:** Launching first for the author's school Physics & CS Subject Week, then opening up for other Russian-speaking schools and teachers.

## Product Purpose

Moonlander is a competitive educational game in physics and computer science in which school teams progress from manual vertical lunar landing to building an onboard fuel-optimal autopilot. Students experience how the roughly 2.6 s Earth–Moon round trip delays corrections based on telemetry. They can calculate braking in advance when the initial conditions are known, then apply kinematics to build an onboard autopilot and compete on fuel efficiency.

## Positioning

- **Pedagogical 3-stage progression:** *Тренажёр* (zero-lag manual flight) → *Управление с Земли* (~2.6 s round-trip Earth–Moon signal delay demonstrating manual control limits) → *Автопилот* (onboard zero-lag control).
- **Anti-copying fairness:** Every team receives an individual *конфигурация аппарата* (dry mass, max thrust, fuel budget, etc.) within its league, making hardcoded thresholds useless to copy from a neighbor's screen; teams are ranked by normalized *КПД посадки* against the theoretical optimal fuel burn for their exact craft and test series.
- **Unified loop-free block + formula editor:** All three leagues share one visual Blockly workspace with a compact single-line *блок формулы* for algebraic expressions—avoiding Python syntax friction and server code sandboxing while preventing nested arithmetic block spaghetti and brute-force lookahead loops.

## Operating Context

- Several students share a school computer with a **Full HD (1920×1080) monitor** and use the app in a regular Chromium window. The page has less space than the monitor resolution allows once the browser toolbar and Windows taskbar are visible.
- **Lesson rhythm:** 40–60 minute school lessons with roughly 25–30 minutes available for autopilot design, debugging in *Полигон*, and submitting the 5-run *испытательная серия*.
- **Classroom competition surfaces:** Team mission flow (`/`), teacher control panel (`/teacher`), public/session leaderboard (`/leaderboard`), and classroom projector display (`/projector/:code`).
- **Deployment footprint:** Designed to serve up to ~50 concurrent teams on a compact VPS (1–2 vCPU, 2–4 GB RAM) with client-side interactive simulation and authoritative server-side re-evaluation of official test series.

## Capabilities and Constraints

- **Three independent leagues:** *Курсанты* (constant mass, instant thrust response, touchdown speed `≤ 5 м/с`), *Пилоты* (constant mass, instant thrust response, touchdown speed `≤ 2 м/с`), and *Испытатели* (variable mass as fuel burns, thrust ramp rate, minimum throttle threshold, touchdown speed `≤ 1 м/с`).
- **Shared deterministic simulation core:** Client and server run the same TypeScript physics and autopilot interpreter (`packages/shared`) backed by SQLite (WAL mode) so *Полигон* previews match official *испытательная серия* grading identically.
- **Scoring & victory ranks:** The official five-run *испытательная серия* uses hidden initial altitudes and descent speeds. Five soft landings with the *резерв возврата* intact on every run earn *посадка с возвратом*. Five soft landings with a reserve shortfall on at least one run earn *посадка в один конец*. Teams with the same rank are ordered by *КПД посадки*.
- **Session recovery without accounts:** Teams enter via lesson session code and recover progress/autopilot drafts on any classroom computer with a short PIN.
- **Strict domain terminology:** All Russian UI copy must adhere to [GLOSSARY.md](GLOSSARY.md) (e.g., *сессия урока*, *команда*, *лига*, *посадочный модуль*, *скорость спуска*, *шаг симуляции*, *конструктор автопилота*, *блок формулы*, *полигон*, *испытательная серия*, *мягкая посадка*, *резерв возврата*, *ранг победы*, *КПД посадки* — avoiding forbidden synonyms listed in the glossary).
- **Undecided product facts:** Multi-language localization, tablet/touch support, and restricted-network/offline asset policies have not been decided.

## Brand Commitments

- **Product name:** Keep the English name «Moonlander».
- **UI language & voice:** Russian-language UI following [GLOSSARY.md](GLOSSARY.md) terminology strictly.

## Evidence on Hand

- Domain glossary and terminology rules: [GLOSSARY.md](GLOSSARY.md)
- Architecture Decision Records: [docs/adr/0001-individual-craft-configs-and-efficiency-scoring.md](docs/adr/0001-individual-craft-configs-and-efficiency-scoring.md), [docs/adr/0002-unified-block-formula-autopilot-editor.md](docs/adr/0002-unified-block-formula-autopilot-editor.md), [docs/adr/0003-shared-simulation-core-and-sqlite.md](docs/adr/0003-shared-simulation-core-and-sqlite.md)
- Working web application covering home, flight stages, autopilot builder, teacher panel, leaderboard, and projector views (`packages/client`, `packages/server`, `packages/shared`).
- **Absences (do not fabricate):** No external school testimonials, usage statistics, press quotes, or third-party endorsements exist yet.

## Product Principles

1. **Zero setup friction in a 40-minute lesson:** Teams enter by session code and PIN with no accounts, no syntax debugging, and automatic draft recovery.
2. **Physics first, not guesswork:** Individual craft configs, loop-free logic, and normalized *КПД посадки* reward genuine physical understanding over trial-and-error copying.
3. **Deterministic parity:** What students see and debug in *Полигон* must match official server evaluation down to the simulation step.
4. **Terminology precision:** Every label, badge, and message uses the exact Russian domain terms from `GLOSSARY.md` so classroom instruction and UI stay aligned.
5. **Keep the interface readable for teammates sharing a screen.** Prioritize the [available page area in a regular Chromium window on a Full HD monitor](docs/agents/manual-testing.md#classroom-browser-viewport).
