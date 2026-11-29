import { createRequire } from 'node:module';
import { extname, dirname, join, resolve } from 'node:path';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const require = createRequire(import.meta.url);
const blocklyMediaDir = resolve(dirname(require.resolve('blockly')), 'media');

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.cur': 'image/x-icon',
};

function blocklyLocalMediaPlugin(): Plugin {
  const prefix = '/blockly-media/';

  return {
    name: 'moonlander-blockly-local-media',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url?.split('?')[0];
        if (!rawUrl || !rawUrl.startsWith(prefix)) {
          next();
          return;
        }
        const filename = rawUrl.slice(prefix.length);
        if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
          res.statusCode = 400;
          res.end();
          return;
        }
        const fullPath = join(blocklyMediaDir, filename);
        if (!existsSync(fullPath)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', MIME_BY_EXT[extname(filename).toLowerCase()] ?? 'application/octet-stream');
        res.end(readFileSync(fullPath));
      });
    },
    generateBundle() {
      for (const entry of readdirSync(blocklyMediaDir, { withFileTypes: true })) {
        if (!entry.isFile()) {
          continue;
        }
        this.emitFile({
          type: 'asset',
          fileName: `blockly-media/${entry.name}`,
          source: readFileSync(join(blocklyMediaDir, entry.name)),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), blocklyLocalMediaPlugin()],
  resolve: {
    alias: {
      '@moonlander/shared': resolve(dirname(fileURLToPath(import.meta.url)), '../shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
