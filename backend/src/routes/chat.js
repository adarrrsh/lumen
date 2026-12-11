import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs/promises';
import { db, id, now, getSettings } from '../db/store.js';
import { requireAuth, asyncH } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { checkInput, checkOutput } from '../services/guardrails.js';
import { detectLanguage } from '../services/text.js';
import { retrieve, documentContext, buildMessages } from '../services/rag.js';
import { chatStream } from '../services/ollama.js';
import { extractText, indexDocument, saveRawText, deleteDocument } from '../services/ingest.js';

const r = Router();
r.use(requireAuth);

const chatLimiter = rateLimit({
  windowMs: 60e3,
  limit: 20,
  keyGenerator: (req) => req.user.id,
  message: { error: 'You are sending messages too quickly. Please wait a moment.' },
});

function ownConv(req, res) {
  const c = db.data.conversations.find((x) => x.id === req.params.id && x.userId === req.user.id);
  if (!c) res.status(404).json({ error: 'Conversation not found' });
  return c;
}

const convDocs = (convId) =>
  db.data.documents.filter((d) => d.scope === `conv:${convId}`).map(({ filePath, ...d }) => d);

r.get('/', (req, res) => {
  const list = db.data.conversations
    .filter((c) => c.userId === req.user.id)
    .sort((a, b) => (b.pinned - a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  res.json({ conversations: list });
});

r.post('/', (req, res) => {
  const c = { id: id(), userId: req.user.id, title: 'New chat', pinned: false, createdAt: now(), updatedAt: now() };
  db.data.conversations.push(c);
  db.save();
  res.status(201).json({ conversation: c });
});

r.get('/:id', (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  const messages = db.data.messages.filter((m) => m.conversationId === c.id);
  res.json({ conversation: c, messages, documents: convDocs(c.id) });
});

r.patch('/:id', (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  if (typeof req.body.title === 'string' && req.body.title.trim()) c.title = req.body.title.trim().slice(0, 120);
  if (typeof req.body.pinned === 'boolean') c.pinned = req.body.pinned;
  db.save();
  res.json({ conversation: c });
});

r.delete('/:id', asyncH(async (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  for (const d of db.data.documents.filter((d) => d.scope === `conv:${c.id}`)) await deleteDocument(d.id);
  db.data.conversations = db.data.conversations.filter((x) => x.id !== c.id);
  db.data.messages = db.data.messages.filter((m) => m.conversationId !== c.id);
  db.save();
  res.json({ ok: true });
}));

/** Attach files to a conversation for analysis (private to this chat). */
r.post('/:id/files', upload.array('files', 5), asyncH(async (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  const docs = [];
  for (const f of req.files || []) {
    const doc = {
      id: id(), type: 'file', scope: `conv:${c.id}`, ownerId: req.user.id, title: f.originalname,
      fileName: f.originalname, size: f.size, mime: f.mimetype, filePath: f.path, status: 'processing', createdAt: now(),
    };
    db.data.documents.push(doc);
    try {
      const { text, pages } = await extractText(f.path, f.originalname);
      doc.pages = pages;
      await saveRawText(doc.id, text);
      await indexDocument(doc, text);
    } catch (e) {
      doc.status = 'error';
      doc.error = e.message;
    }
    const { filePath, ...pub } = doc;
    docs.push(pub);
  }
  c.updatedAt = now();
  db.save();
  res.status(201).json({ documents: docs });
}));

r.delete('/:id/files/:docId', asyncH(async (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  const d = db.data.documents.find((x) => x.id === req.params.docId && x.scope === `conv:${c.id}`);
  if (!d) return res.status(404).json({ error: 'File not found' });
  await deleteDocument(d.id);
  res.json({ ok: true });
}));

r.post('/:id/messages/:msgId/feedback', (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  const m = db.data.messages.find((x) => x.id === req.params.msgId && x.conversationId === c.id);
  if (!m) return res.status(404).json({ error: 'Message not found' });
  m.feedback = ['up', 'down'].includes(req.body.value) ? req.body.value : null;
  db.save();
  res.json({ ok: true });
});

/**
 * Send a message and stream the answer as Server-Sent Events.
 * Events: meta {sources, language, flags} → token {t}* → done {message} | error {error}
 */
r.post('/:id/messages', chatLimiter, asyncH(async (req, res) => {
  const c = ownConv(req, res);
  if (!c) return;
  const settings = getSettings();
  const { content = '', language = 'auto', mode = 'chat', docId } = req.body || {};

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });

  const guard = checkInput(content, settings);
  const userMsg = {
    id: id(), conversationId: c.id, role: 'user', content: guard.allowed ? guard.text : String(content).slice(0, settings.guardrails.maxInputChars),
    createdAt: now(), flags: guard.flags, mode, docId: docId || null,
  };
  db.data.messages.push(userMsg);
  if (c.title === 'New chat') c.title = userMsg.content.replace(/\s+/g, ' ').slice(0, 60) || 'New chat';
  c.updatedAt = now();
  send('user', { message: userMsg });

  if (!guard.allowed) {
    const m = { id: id(), conversationId: c.id, role: 'assistant', content: guard.message, sources: [], flags: guard.flags, blocked: true, createdAt: now() };
    db.data.messages.push(m);
    db.save();
    send('done', { message: m });
    return res.end();
  }

  const lang = language === 'auto' ? detectLanguage(guard.text) : language;
  const started = Date.now();
  let answer = '';
  try {
    let sources = [];
    if (mode === 'analyze' && docId && db.data.documents.some((d) => d.id === docId && d.scope === `conv:${c.id}`)) {
      sources = documentContext(docId);
    } else {
      sources = await retrieve(guard.text, { conversationId: c.id, settings });
    }
    send('meta', { sources, language: lang, flags: guard.flags });

    const history = db.data.messages
      .filter((m) => m.conversationId === c.id && m.id !== userMsg.id && !m.blocked)
      .slice(-settings.historyTurns)
      .map((m) => ({ role: m.role, content: m.content }));

    const messages = buildMessages({ settings, history, question: guard.text, sources, language: lang, mode });
    for await (const t of chatStream({
      model: settings.chatModel,
      messages,
      options: { temperature: settings.temperature, num_ctx: 4096 },
      signal: abort.signal,
    })) {
      answer += t;
      send('token', { t });
    }

    const out = checkOutput(answer, settings);
    const cited = new Set([...out.text.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]));
    const m = {
      id: id(), conversationId: c.id, role: 'assistant', content: out.text,
      sources: sources.map((s) => ({ ...s, cited: cited.has(s.n), passages: s.passages.map((p) => p.slice(0, 600)) })),
      language: lang, flags: out.flags, model: settings.chatModel, latencyMs: Date.now() - started, createdAt: now(),
    };
    db.data.messages.push(m);
    c.updatedAt = now();
    db.save();
    send('done', { message: m });
  } catch (e) {
    const aborted = abort.signal.aborted;
    if (answer && aborted) {
      db.data.messages.push({ id: id(), conversationId: c.id, role: 'assistant', content: `${answer}\n\n_(stopped)_`, sources: [], createdAt: now() });
      db.save();
    }
    if (!aborted) {
      const msg = e.cause?.code === 'ECONNREFUSED'
        ? 'Cannot reach Ollama. Make sure it is running (`ollama serve`).'
        : /not found/i.test(e.message) ? `Model not found. Run \`ollama pull ${settings.chatModel}\` or pick another model in Settings.` : e.message;
      send('error', { error: msg });
    }
  }
  res.end();
}));

export default r;
