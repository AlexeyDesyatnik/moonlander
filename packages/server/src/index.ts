import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const databasePath = process.env.DATABASE_PATH ?? 'data/moonlander.db';
const organizerPassword = process.env.ORGANIZER_PASSWORD;

async function main(): Promise<void> {
  const app = await createApp({ logger: true, databasePath, organizerPassword });
  if (!organizerPassword) {
    app.log.warn('ORGANIZER_PASSWORD is not set: the teacher panel login is disabled');
  }

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down Moonlander server');
    app
      .close()
      .then(() => process.exit(0))
      .catch((err: unknown) => {
        app.log.error(err, 'Error during shutdown');
        process.exit(1);
      });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  await app.listen({ port, host });
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
