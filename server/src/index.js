import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { pubsub } from './realtime/pubsub.js';
import { wsHub } from './realtime/wsHub.js';
import { ensureAdminUser, ensureDemoMatch } from './services/matchEngine.js';
import { demoSimulator } from './services/simulator.js';

export async function startServer({
  port = env.port,
  enableSimulator = env.demoSimulatorEnabled,
} = {}) {
  await connectDB();
  await pubsub.init();
  await ensureAdminUser();
  const demoMatch = await ensureDemoMatch();

  const app = createApp();
  const httpServer = http.createServer(app);
  wsHub.attach(httpServer);

  await new Promise((resolve) => {
    httpServer.listen(port, resolve);
  });

  const address = httpServer.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  console.log(`[server] Krikbuzz Live listening on http://localhost:${actualPort}`);

  if (enableSimulator && (demoMatch.simulatorRunning || env.demoAutoLoop)) {
    demoSimulator.start();
  }

  return {
    app,
    httpServer,
    port: actualPort,
    async stop() {
      demoSimulator.stop();
      await wsHub.close();
      await pubsub.close();
      await new Promise((resolve) => httpServer.close(() => resolve()));
      await disconnectDB();
    },
  };
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}
