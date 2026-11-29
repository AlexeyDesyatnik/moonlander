import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const builtClientDistDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../client/dist');

describe('Seam 2: Server HTTP interface and static asset serving', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function createTempStaticDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'moonlander-static-'));
    tempDirs.push(dir);
    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html lang="ru"><head><title>Moonlander</title></head><body><div id="root"></div></body></html>',
      'utf8',
    );
    writeFileSync(join(dir, 'app.js'), 'console.log("moonlander");', 'utf8');
    return dir;
  }

  it('responds with ok on GET /api/health', async () => {
    const app = await createApp({ staticDir: createTempStaticDir() });
    try {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        status: 'ok',
        service: 'moonlander',
      });
    } finally {
      await app.close();
    }
  });

  it('serves built static files and SPA fallback without external CDN dependencies', async () => {
    const app = await createApp({ staticDir: createTempStaticDir() });
    try {
      const indexRes = await app.inject({ method: 'GET', url: '/' });
      expect(indexRes.statusCode).toBe(200);
      expect(indexRes.headers['content-type']).toContain('text/html');
      expect(indexRes.body).toContain('<title>Moonlander</title>');
      expect(indexRes.body).not.toMatch(/https?:\/\//i);

      const assetRes = await app.inject({ method: 'GET', url: '/app.js' });
      expect(assetRes.statusCode).toBe(200);
      expect(assetRes.body).toContain('console.log("moonlander")');

      const spaRes = await app.inject({ method: 'GET', url: '/free-flight' });
      expect(spaRes.statusCode).toBe(200);
      expect(spaRes.headers['content-type']).toContain('text/html');
      expect(spaRes.body).toContain('<div id="root"></div>');
    } finally {
      await app.close();
    }
  });

  it('returns 404 JSON for unknown /api routes instead of SPA index.html', async () => {
    const app = await createApp({ staticDir: createTempStaticDir() });
    try {
      const res = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
      expect(res.statusCode).toBe(404);
      expect(res.headers['content-type']).toContain('application/json');
    } finally {
      await app.close();
    }
  });

  it('returns 404 for missing static assets instead of SPA index.html', async () => {
    const app = await createApp({ staticDir: createTempStaticDir() });
    try {
      for (const missingAssetUrl of [
        '/assets/missing-chunk.js',
        '/assets/missing-style.css?v=1',
        '/blockly-media/sprites.png',
        '/blockly-media/missing-no-ext',
        '/favicon.ico',
        '/missing.js',
      ]) {
        const res = await app.inject({ method: 'GET', url: missingAssetUrl });
        expect(res.statusCode, `expected 404 for ${missingAssetUrl}`).toBe(404);
        expect(res.body).not.toContain('<div id="root">');
      }

      // SPA navigation routes still receive index.html
      for (const spaRoute of ['/teacher', '/leaderboard?league=cadets', '/projector/ABC123']) {
        const res = await app.inject({ method: 'GET', url: spaRoute });
        expect(res.statusCode, `expected 200 for ${spaRoute}`).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
        expect(res.body).toContain('<div id="root"></div>');
      }
    } finally {
      await app.close();
    }
  });

  it.skipIf(!existsSync(join(builtClientDistDir, 'index.html')))(
    'serves the real built client bundle with zero external CDN links',
    async () => {
      const app = await createApp();
      try {
        const res = await app.inject({ method: 'GET', url: '/' });
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
        expect(res.body).toContain('Moonlander');
        expect(res.body).not.toMatch(/https?:\/\//i);
      } finally {
        await app.close();
      }
    },
  );
});
