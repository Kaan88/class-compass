import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { stripMcpPlugin } from './scripts/stripMcp.ts';
import { appWorkerPlugin } from './scripts/appWorker.ts';
import { isThemeWebp } from './scripts/themePictureFiles.ts';

/**
 * The personal student page (S10) is its own small entry (student.html), served by the server at
 * `/s`; the Super Speakers scorer app (scorer.html at `/p` and `/p/app`) and board (board.html at
 * `/board`, S12) likewise. In development the same paths are rewritten to the entries here.
 */
const studentPageInDev = (): Plugin => ({
  name: 'cc-student-page',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/s' || req.url?.startsWith('/s?')) req.url = `/student.html${req.url.slice(2)}`;
      // Super Speakers (S12): the scorer link page, the installed scorer app and the board.
      else if (req.url && /^\/(?:p|p\/app)(?:\?|$)/u.test(req.url)) req.url = `/scorer.html${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`;
      else if (req.url && /^\/board(?:\?|$)/u.test(req.url)) req.url = `/board.html${req.url.slice('/board'.length)}`;
      next();
    });
  },
});

export default defineConfig({
  // stripMcpPlugin (S14i): the AI tool descriptions on the shared contracts are for the server only.
  // appWorkerPlugin (S26b, D-190): the teacher and classroom app's service worker, `/app-sw.js`.
  plugins: [stripMcpPlugin(), react(), tailwindcss(), studentPageInDev(), appWorkerPlugin()],
  // `.env` belongs to the Node server (`--env-file-if-exists=.env`) and sets NODE_ENV=development for
  // local runs. Vite must not read it: a NODE_ENV from `.env` makes `vite build` emit React's
  // development build (twice the size; caught by the S14d student budget). The client uses no VITE_ vars.
  envDir: false,
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    sourcemap: true,
    // S53 (D-309): the avatar layer pictures are always files (never base64 in a script), however small.
    // S56e (D-329): and so are the theme pictures (`scripts/appWorker.ts` fails the build on an inlined one).
    assetsInlineLimit: (file) => (/[\\/]avatars[\\/]layers[\\/]/u.test(file) || isThemeWebp(file) ? false : undefined),
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        student: fileURLToPath(new URL('./student.html', import.meta.url)),
        scorer: fileURLToPath(new URL('./scorer.html', import.meta.url)),
        board: fileURLToPath(new URL('./board.html', import.meta.url)),
      },
      // Validation + offline storage libraries, and the accessible UI primitives, in their own
      // long-cached chunks (keeps every chunk < 500 kB; S9 added the importer page, S10 the student entry).
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-data', test: /node_modules[\\/](zod|dexie)[\\/]/ },
            // S14c (D-150): split by the entries that use them, so the student page does not load what
            // only the teacher app needs (react-aria's drag and drop and GridList for the group screens).
            {
              name: 'vendor-ui',
              test: /node_modules[\\/](react-aria|react-aria-components|react-stately|@react-aria|@react-stately|@react-types|@internationalized)[\\/]/,
              entriesAware: true,
              entriesAwareMergeThreshold: 10_000,
            },
            // S10: shared by the main app and the student page entry.
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-tanstack', test: /node_modules[\\/]@tanstack[\\/]/ },
            // Area dictionaries (S19a, D-179) stay with the screens that import them.
            { name: 'i18n', test: /src[\\/]shared[\\/]i18n[\\/](?!areas[\\/])/ },
            // S23a (D-182): the staff dictionary, every string the student page never shows, in its own
            // long-cached chunk for the entries that register it (never loaded by the student page).
            { name: 'i18n-staff', test: /src[\\/]shared[\\/]i18n[\\/]areas[\\/]staff/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // The board's Server-Sent Events stream passes through unbuffered (D-134): the proxy keeps the
      // connection open (no timeout) and never compresses or buffers `text/event-stream`.
      '/api': {
        target: 'http://127.0.0.1:3210',
        changeOrigin: false,
        timeout: 0,
        proxyTimeout: 0,
        configure: (proxy) => {
          proxy.on('proxyRes', (res) => {
            if (String(res.headers['content-type'] ?? '').startsWith('text/event-stream')) res.headers['cache-control'] = 'no-store, no-transform';
          });
        },
      },
      '/healthz': 'http://127.0.0.1:3210',
      // The AI tools endpoint (S14h1, D-160), so the address shown on Profile → AI tools works in development.
      '/mcp': { target: 'http://127.0.0.1:3210', changeOrigin: false },
      // OAuth for AI apps (S14h2, D-160). Only the server's endpoints: /oauth/consent is a page of this client.
      '^/oauth/(register|authorize|token|revoke)': { target: 'http://127.0.0.1:3210', changeOrigin: false },
      '^/\\.well-known/oauth-': { target: 'http://127.0.0.1:3210', changeOrigin: false },
    },
  },
});
