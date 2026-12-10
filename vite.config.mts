import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

interface CspDirective {
  name: string;
  sources: string[];
}

function productionCspFromJson(): string {
  // Same single source as src/shared/security/csp.ts, read as JSON so Vite never mixes CJS/ESM loaders.
  const raw = JSON.parse(fs.readFileSync(path.join(here, 'src/shared/security/csp.json'), 'utf8')) as {
    directives: CspDirective[];
  };
  return raw.directives.map((d) => `${d.name} ${d.sources.join(' ')}`).join('; ');
}

function productionCspMeta(): Plugin {
  return {
    name: 'gym-production-csp-meta',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        // Dev HMR needs the loopback dev origin supplied by Main's response header CSP; production
        // file:// loads get the strict local-only CSP directly in built index.html.
        if (!ctx.bundle) return [];
        return [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: productionCspFromJson() },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  };
}

export default defineConfig({
  root: path.join(here, 'src/renderer'),
  base: './',
  plugins: [react(), tailwindcss(), productionCspMeta()],
  resolve: {
    alias: {
      '@shared': path.join(here, 'src/shared'),
      '@renderer': path.join(here, 'src/renderer/src'),
    },
  },
  // Pre-bundle eagerly imported & dynamically imported UI dependencies up front: late discovery
  // (e.g. lucide-react after PreviewBar's dynamic import) would re-hash .vite/deps while hmr:false.
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'lucide-react'],
    entries: ['index.html', 'src/main.tsx', 'src/dev/PreviewBar.tsx', 'src/dev/browser-preview.ts'],
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'],
    warmup: {
      clientFiles: ['./src/main.tsx', './src/App.tsx', './src/dev/PreviewBar.tsx', './src/dev/browser-preview.ts'],
    },
  },
  build: {
    outDir: path.join(here, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome142',
    // Tailwind v4 Rolldown transform emits no CSS map; dev server keeps full maps.
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/recharts/') || id.includes('/d3-')) return 'charts';
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/react-router')) return 'vendor';
          return undefined;
        },
      },
    },
  },
});
