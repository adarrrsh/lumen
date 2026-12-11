import { Router } from 'express';
import { db, id, now } from '../db/store.js';
import { requireAuth, requireAdmin, asyncH } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { extractText, indexDocument, saveRawText, loadRawText, deleteDocument } from '../services/ingest.js';
import { assertSafeUrl } from '../services/crawler.js';
import { refreshSource, isRunning } from '../services/sources.js';
import * as vectors from '../services/vectorStore.js';

const r = Router();
r.use(requireAuth, requireAdmin);

const pub = ({ filePath, ...d }) => d;

r.get('/stats', (req, res) => {
  const docs = db.data.documents.filter((d) => d.scope === 'global');
  res.json({
    documents: docs.length,
    files: docs.filter((d) => d.type === 'file').length,
    webPages: docs.filter((d) => d.type === 'web').length,
    sources: db.data.sources.length,
    errors: docs.filter((d) => d.status === 'error').length,
    lastUpdated: docs.map((d) => d.updatedAt).filter(Boolean).sort().pop() || null,
    users: db.data.users.length,
    conversations: db.data.conversations.length,
    ...vectors.stats(),
  });
});

r.get('/documents', (req, res) => {
  const docs = db.data.documents
    .filter((d) => d.scope === 'global' && (!req.query.type || d.type === req.query.type))
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
    .map(pub);
  res.json({ documents: docs });
});

/** Upload files to the shared knowledge base. Indexing continues in the background. */
r.post('/documents', upload.array('files', 10), asyncH(async (req, res) => {
  const docs = (req.files || []).map((f) => {
    const doc = {
      id: id(), type: 'file', scope: 'global', ownerId: req.user.id, title: f.originalname, fileName: f.originalname,
      size: f.size, mime: f.mimetype, filePath: f.path, status: 'processing', createdAt: now(),
    };
    db.data.documents.push(doc);
    return doc;
  });
  db.save();
  res.status(202).json({ documents: docs.map(pub) });
  for (const doc of docs) {
    try {
      const { text, pages } = await extractText(doc.filePath, doc.fileName);
      doc.pages = pages;
      await saveRawText(doc.id, text);
      await indexDocument(doc, text);
    } catch (e) {
      Object.assign(doc, { status: 'error', error: e.message });
      db.save();
    }
  }
}));

/** Add a raw text/markdown note directly. */
r.post('/notes', asyncH(async (req, res) => {
  const { title, content } = req.body || {};
  if (!title?.trim() || !content?.trim()) return res.status(400).json({ error: 'Title and content are required' });
  const doc = { id: id(), type: 'note', scope: 'global', ownerId: req.user.id, title: title.trim(), size: content.length, status: 'processing', createdAt: now() };
  db.data.documents.push(doc);
  await saveRawText(doc.id, content);
  await indexDocument(doc, content);
  res.status(201).json({ document: pub(doc) });
}));

r.post('/documents/:id/reindex', asyncH(async (req, res) => {
  const doc = db.data.documents.find((d) => d.id === req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  const text = await loadRawText(doc.id).catch(() => null);
  if (!text) return res.status(409).json({ error: 'Original text missing; please upload again' });
  await indexDocument(doc, text);
  res.json({ document: pub(doc) });
}));

r.delete('/documents/:id', asyncH(async (req, res) => {
  await deleteDocument(req.params.id);
  res.json({ ok: true });
}));

/* ---------------- Web sources (crawling + scheduled refresh) ---------------- */

r.get('/sources', (req, res) => {
  res.json({ sources: db.data.sources.map((s) => ({ ...s, running: isRunning(s.id) })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
});

r.post('/sources', asyncH(async (req, res) => {
  const { url, name, maxDepth = 1, maxPages = 15, intervalHours = 24 } = req.body || {};
  try { await assertSafeUrl(url); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (db.data.sources.some((s) => s.url === url)) return res.status(409).json({ error: 'This URL is already a source' });
  const s = {
    id: id(), url, name: name?.trim() || new URL(url).hostname, ownerId: req.user.id,
    maxDepth: Math.min(Math.max(+maxDepth || 0, 0), 3),
    maxPages: Math.min(Math.max(+maxPages || 1, 1), 200),
    intervalHours: Math.max(+intervalHours || 0, 0),
    enabled: true, status: 'queued', pageCount: 0, createdAt: now(), nextRunAt: now(),
  };
  db.data.sources.push(s);
  db.save();
  res.status(201).json({ source: s });
  refreshSource(s.id).catch((e) => console.error('[sources]', e));
}));

r.patch('/sources/:id', (req, res) => {
  const s = db.data.sources.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Source not found' });
  const { name, maxDepth, maxPages, intervalHours, enabled } = req.body || {};
  if (name) s.name = String(name).slice(0, 100);
  if (maxDepth !== undefined) s.maxDepth = Math.min(Math.max(+maxDepth, 0), 3);
  if (maxPages !== undefined) s.maxPages = Math.min(Math.max(+maxPages, 1), 200);
  if (intervalHours !== undefined) {
    s.intervalHours = Math.max(+intervalHours, 0);
    s.nextRunAt = s.intervalHours > 0 ? new Date(new Date(s.lastRunAt || Date.now()).getTime() + s.intervalHours * 3600e3).toISOString() : null;
  }
  if (typeof enabled === 'boolean') s.enabled = enabled;
  db.save();
  res.json({ source: s });
});

r.post('/sources/:id/refresh', (req, res) => {
  const s = db.data.sources.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Source not found' });
  if (isRunning(s.id)) return res.status(409).json({ error: 'Already crawling' });
  refreshSource(s.id).catch((e) => console.error('[sources]', e));
  res.status(202).json({ ok: true });
});

r.delete('/sources/:id', asyncH(async (req, res) => {
  for (const d of db.data.documents.filter((d) => d.sourceId === req.params.id)) await deleteDocument(d.id);
  db.data.sources = db.data.sources.filter((s) => s.id !== req.params.id);
  db.save();
  res.json({ ok: true });
}));

export default r;
