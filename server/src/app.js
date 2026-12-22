import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { authRouter } from './routes/auth.js';
import { matchesRouter } from './routes/matches.js';
import { pubsub } from './realtime/pubsub.js';
import { wsHub } from './realtime/wsHub.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: env.clientOrigin === '*' ? true : env.clientOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: env.instanceId,
      pubsub: pubsub.mode,
      connectedClients: wsHub.getConnectedCount(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter);

  // Serve built React PWA in production when present
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) {
      console.error('[server] Error:', err);
    }
    res.status(status).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
