## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues (`AlexeyDesyatnik/moonlander`) via `gh`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Manual testing

When running the built app via `npm start`, `@fastify/static` (`wildcard: false`) indexes `packages/client/dist` **once at startup**. After any client/shared/server rebuild during manual testing, **always stop and restart `npm start`** (or use Vite dev mode `npm run dev:client` + `npm run dev:server`), otherwise new hashed JS/CSS bundles fall through to the SPA `index.html` fallback and cause a blank white screen. See `docs/agents/manual-testing.md`.
