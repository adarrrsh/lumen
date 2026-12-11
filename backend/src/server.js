import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import { config } from './config.js';
import { db, getSettings } from './db/store.js';
import * as vectors from './services/vectorStore.js';
import { health, listModels } from './services/ollama.js';
import { startScheduler } from './services/sources.js';
import authRoutes from './routes/auth.js';
import chatRoutes from './routes/chat.js';
import knowledgeRoutes from './routes/knowledge.js';
import adminRoutes from './routes/admin.js';
import { requireAuth } from './middleware/auth.js';

vectors.load();

// Documents left mid-processing by a restart are marked so admins can re-index.
for (const d of db.data.documents) if (d.status === 'processing') Object.assign(d, { status: 'error', error: 'Interrupted — click re-index' });

const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: config.isProd ? undefined : false, crossOriginEmbedderPolicy: false }));
app.use(cors({ origin: config.corsOrigin.split(','), credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (req, res) => {
  const o = await health();
  let models = [];
  if (o.ok) models = await listModels().catch(() => []);
  const s = getSettings();
  const has = (m) => models.some((x) => x.name === m || x.name === `${m}:latest`);
  res.json({
    ok: true,
    ollama: o,
    chatModel: { name: s.chatModel, installed: has(s.chatModel) },
    embedModel: { name: s.embedModel, installed: has(s.embedModel) },
  });
});

app.get('/api/config', requireAuth, (req, res) => {
  const s = getSettings();
  res.json({ assistantName: s.assistantName, chatModel: s.chatModel, maxInputChars: s.guardrails.maxInputChars, maxUploadMb: config.maxUploadMb });
});

app.use('/api/auth', authRoutes);
app.use('/api/conversations', chatRoutes);
app.use('/api/kb', knowledgeRoutes);
app.use('/api/admin', adminRoutes);

// Serve the built frontend in production.
const dist = path.resolve(config.root, '../frontend/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? `File too large (max ${config.maxUploadMb} MB)` : err.message;
    return res.status(400).json({ error: msg });
  }
  if (err?.message?.startsWith('Unsupported file type')) return res.status(400).json({ error: err.message });
  console.error('[error]', err);
  if (res.headersSent) return res.end();
  res.status(err.status || 500).json({ error: config.isProd ? 'Something went wrong' : err.message });
});

app.listen(config.port, async () => {
  console.log(`\n  Lumen RAG API → http://localhost:${config.port}`);
  const o = await health();
  console.log(o.ok ? `  Ollama ${o.version} connected at ${config.ollamaUrl}` : `  ⚠ Ollama not reachable at ${config.ollamaUrl} — run "ollama serve"`);
  startScheduler();
});
