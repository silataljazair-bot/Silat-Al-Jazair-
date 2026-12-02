import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { getDb } from './src/server/db.ts';
import { createAuthRouter } from './src/server/routes/auth.ts';
import { createCoreRouter } from './src/server/routes/core.ts';
import { createCaisseRouter, createVoyageurRouter } from './src/server/routes/caisse_voyageur.ts';
import { getSilatEnv } from './src/server/config.ts';

async function startServer() {
  const app = express();
  const db = getDb();

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'SILAT CORE', env: getSilatEnv() });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/core', createCoreRouter(db));
  app.use('/api/caisse', createCaisseRouter(db));
  app.use('/api/voyageur', createVoyageurRouter(db));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SILAT AL DJAZAÏR server running on http://0.0.0.0:${port} (${getSilatEnv()})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SILAT server:', err);
  process.exit(1);
});
