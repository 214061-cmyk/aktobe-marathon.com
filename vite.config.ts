// @ts-nocheck
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Custom dev middleware for local /api/* testing
function localApiPlugin() {
  const routes: Record<string, string> = {
    '/api/send-email': 'api/send-email.js',
    '/api/public-participants': 'api/public-participants.js',
    '/api/register': 'api/register.js',
    '/api/check-promo': 'api/check-promo.js',
    '/api/admin': 'api/admin.js',
    '/api/expo': 'api/expo.js',
  };

  return {
    name: 'local-api-plugin',
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: any) => {
        const pathname = (req.url || '').split('?')[0];
        const handlerPath = routes[pathname];
        if (!handlerPath) {
          return next();
        }

        let bodyStr = '';
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          await new Promise<void>((resolve) => {
            req.on('data', (chunk: any) => { bodyStr += chunk; });
            req.on('end', () => resolve());
          });
        }

        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          const absPath = path.resolve(process.cwd(), handlerPath);
          const moduleUrl = `${pathToFileURL(absPath).href}?t=${Date.now()}`;
          const handler = (await import(/* @vite-ignore */ moduleUrl)).default;

          const mockRes = {
            statusCode: 200,
            status(code: number) {
              this.statusCode = code;
              return this;
            },
            json(data: any) {
              res.statusCode = this.statusCode;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(data));
            }
          };

          await handler({ method: req.method, url: req.url, headers: req.headers, body }, mockRes);
        } catch (e: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: e?.message || 'Internal server error' }));
        }
      });
    }
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) {
    if (v && !process.env[k]) {
      process.env[k] = v;
    }
  }
  return {
    plugins: [
      react(),
      tailwindcss(),
      localApiPlugin(),
    ],
  };
})
