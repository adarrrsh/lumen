import { Router } from 'express';
import { db, getSettings, updateSettings } from '../db/store.js';
import { requireAuth, requireAdmin, publicUser, asyncH } from '../middleware/auth.js';
import { listModels, pullModel } from '../services/ollama.js';
import { indexDocument, loadRawText } from '../services/ingest.js';

const r = Router();
r.use(requireAuth, requireAdmin);

r.get('/settings', (req, res) => res.json({ settings: getSettings() }));

r.put('/settings', (req, res) => {
  const allowed = ['assistantName', 'chatModel', 'embedModel', 'temperature', 'topK', 'minScore', 'historyTurns', 'recencyBoost', 'strictGrounding', 'allowRegistration', 'systemPrompt', 'guardrails'];
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
  if (patch.temperature !== undefined) patch.temperature = Math.min(Math.max(+patch.temperature, 0), 1.5);
  if (patch.topK !== undefined) patch.topK = Math.min(Math.max(+patch.topK, 1), 12);
  if (patch.minScore !== undefined) patch.minScore = Math.min(Math.max(+patch.minScore, 0), 0.95);
  if (patch.historyTurns !== undefined) patch.historyTurns = Math.min(Math.max(+patch.historyTurns, 0), 20);
  const before = getSettings().embedModel;
  const settings = updateSettings(patch);
  const stale = db.data.documents.filter((d) => d.status === 'ready' && d.embedModel !== settings.embedModel).length;
  res.json({ settings, reindexNeeded: before !== settings.embedModel || stale > 0, staleDocuments: stale });
});

r.get('/models', asyncH(async (req, res) => {
  try {
    res.json({ models: await listModels() });
  } catch (e) {
    res.status(503).json({ error: 'Cannot reach Ollama', models: [] });
  }
}));

r.post('/models/pull', asyncH(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!/^[\w.\-/:]+$/.test(name)) return res.status(400).json({ error: 'Invalid model name' });
  await pullModel(name);
  res.json({ ok: true, models: await listModels() });
}));

/** Re-embed every document with the current embedding model (after a model change). */
let reindexing = null;
r.post('/reindex', (req, res) => {
  if (reindexing) return res.status(409).json({ error: 'Re-index already in progress', progress: reindexing });
  const docs = db.data.documents.filter((d) => d.embedModel !== getSettings().embedModel || req.body?.all);
  reindexing = { done: 0, total: docs.length };
  res.status(202).json({ progress: reindexing });
  (async () => {
    for (const d of docs) {
      const text = await loadRawText(d.id).catch(() => null);
      if (text) await indexDocument(d, text);
      reindexing.done++;
    }
    reindexing = null;
  })();
});
r.get('/reindex', (req, res) => res.json({ progress: reindexing }));

r.get('/users', (req, res) => {
  res.json({
    users: db.data.users.map((u) => ({
      ...publicUser(u),
      disabled: !!u.disabled,
      lastLoginAt: u.lastLoginAt,
      conversations: db.data.conversations.filter((c) => c.userId === u.id).length,
    })),
  });
});

r.patch('/users/:id', (req, res) => {
  const u = db.data.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (u.id === req.user.id) return res.status(400).json({ error: "You can't change your own role or status" });
  if (['admin', 'user'].includes(req.body.role)) u.role = req.body.role;
  if (typeof req.body.disabled === 'boolean') u.disabled = req.body.disabled;
  db.save();
  res.json({ user: publicUser(u) });
});

export default r;
