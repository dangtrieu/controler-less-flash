/// <reference types="node" />
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDefaultNativeHidService,
  createNativeHidMiddleware,
} from './nativeHidBridge';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(THIS_DIR, '..', 'dist');
const PORT = Number(process.env.PORT || 3000);

const app = express();
const service = createDefaultNativeHidService();
const hidMiddleware = createNativeHidMiddleware(service);

app.use((req, res, next) => {
  void hidMiddleware(req, res, next);
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(
    `[UmbraNativeService] Running on http://localhost:${PORT} (state: ${service.getStatus().stateFilePath})`
  );
});

const shutdown = () => {
  service.dispose();
  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
