import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { openDatabase } from './db.js';
import { registerLessonRoutes } from './lessonRoutes.js';
import { LessonStore } from './lessonStore.js';

export interface AppOptions {
  readonly staticDir?: string;
  readonly logger?: boolean;
  /** SQLite file path (WAL mode); defaults to a throwaway in-memory database. */
  readonly databasePath?: string;
  /** Organizer password for the teacher panel; teacher login is disabled when empty. */
  readonly organizerPassword?: string;
  /** Injectable server clock in milliseconds since epoch (used in tests). */
  readonly now?: () => number;
}

const currentDir = dirname(fileURLToPath(import.meta.url));
const defaultStaticDir = resolve(currentDir, '../../client/dist');

export async function createApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'moonlander',
  }));

  const db = openDatabase(options.databasePath ?? ':memory:');
  app.addHook('onClose', async () => {
    db.close();
  });
  registerLessonRoutes(app, {
    store: new LessonStore(db, options.now),
    organizerPassword: options.organizerPassword,
  });

  const staticDir = options.staticDir ?? defaultStaticDir;
  const hasStaticDir = existsSync(staticDir);

  if (hasStaticDir) {
    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      wildcard: false,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/') || request.url === '/api') {
      return reply.code(404).send({ error: 'Not Found' });
    }
    if (hasStaticDir && request.method === 'GET') {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Not Found' });
  });

  return app;
}
