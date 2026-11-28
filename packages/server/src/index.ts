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
  await app.listen({ port, host });
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
