import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'data');
const uploadDir = path.join(dataDir, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

function jwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const f = path.join(dataDir, '.jwt_secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}

export const config = {
  root,
  dataDir,
  uploadDir,
  port: Number(process.env.PORT) || 8787,
  ollamaUrl: (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
  chatModel: process.env.CHAT_MODEL || 'qwen2.5:0.5b',
  embedModel: process.env.EMBED_MODEL || 'granite-embedding:278m',
  jwtSecret: jwtSecret(),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5180',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 20,
  allowPrivateCrawl: process.env.ALLOW_PRIVATE_CRAWL === 'true',
  isProd: process.env.NODE_ENV === 'production',
};

/** Default runtime settings (editable by admins from the UI, persisted in db.json). */
export const defaultSettings = {
  assistantName: 'Lumen',
  chatModel: config.chatModel,
  embedModel: config.embedModel,
  temperature: 0.2,
  topK: 5,
  minScore: 0.3,
  historyTurns: 6,
  recencyBoost: true,
  strictGrounding: false,
  allowRegistration: true,
  systemPrompt: '',
  guardrails: {
    promptInjection: true,
    piiRedaction: true,
    harmfulContent: true,
    maxInputChars: 4000,
    blockedTerms: [],
  },
};
