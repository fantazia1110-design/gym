import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createPreviewRuntime } from './dev-preview-api.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const port = Number(process.env['PORT'] ?? 5173);

const preview = await createPreviewRuntime({
  repoRoot,
  migrationsDir: path.join(repoRoot, 'migrations'),
});

const vite = await createServer({
  configFile: path.join(repoRoot, 'vite.config.mts'),
  root: path.join(repoRoot, 'src/renderer'),
  define: {
    'import.meta.env.VITE_BROWSER_PREVIEW': JSON.stringify('true'),
  },
  plugins: [
    {
      name: 'gym-browser-trial-api',
      configureServer(server) {
        // Pre-internal middleware: must run before Vite's SPA fallback / 404 handler.
        server.middlewares.use((req, res, next) => {
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Referrer-Policy', 'no-referrer');
          next();
        });
        server.middlewares.use('/__preview', preview.handler);
      },
    },
  ],
  server: {
    host: '0.0.0.0',
    port,
    strictPort: true,
    // Behind the HTTPS sandbox reverse proxy, HMR ws on :5173 is unnecessary for a click-through trial.
    hmr: false,
    allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'],
  },
});

await vite.listen();
process.stdout.write(`\nBrowser trial ready on 0.0.0.0:${port} (isolated data: ${path.relative(repoRoot, preview.root)})\n`);

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  try {
    await vite.close();
    await preview.close();
  } finally {
    process.exit(0);
  }
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
