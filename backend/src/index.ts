import dotenv from 'dotenv';
dotenv.config();

import { createApp } from './app.js';
import { createHocuspocusServer } from './hocuspocus.js';

const PORT = Number(process.env.PORT) || 4000;
const HOCUSPOCUS_PORT = process.env.HOCUSPOCUS_PORT
  ? Number(process.env.HOCUSPOCUS_PORT)
  : null;

const app = createApp();

if (HOCUSPOCUS_PORT && HOCUSPOCUS_PORT !== PORT) {
  // Local dev mode: Express HTTP on PORT, Hocuspocus WS on HOCUSPOCUS_PORT
  const hocuspocus = createHocuspocusServer(HOCUSPOCUS_PORT);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Converge HTTP API] Server running on http://localhost:${PORT}`);
  });
  hocuspocus.listen().then(() => {
    console.log(`[Converge Hocuspocus WS] Running on ${hocuspocus.webSocketURL}`);
  });
} else {
  // Single-port PaaS mode (Railway / Render / Fly.io): Express HTTP + Hocuspocus WS share PORT
  const hocuspocus = createHocuspocusServer(PORT);
  hocuspocus.httpServer.removeAllListeners('request');
  hocuspocus.httpServer.on('request', app);

  hocuspocus.listen().then(() => {
    console.log(`[Converge Unified Server] HTTP + WebSocket running on port ${PORT}`);
  });
}
