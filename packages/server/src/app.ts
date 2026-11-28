import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';

export interface AppOptions {
  readonly staticDir?: string;
  readonly logger?: boolean;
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
