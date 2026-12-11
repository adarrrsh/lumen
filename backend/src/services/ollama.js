import { config } from '../config.js';

const base = () => config.ollamaUrl;

async function call(pathname, body, opts = {}) {
  const res = await fetch(`${base()}${pathname}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: opts.signal,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const err = new Error(`Ollama ${pathname} failed (${res.status}): ${txt.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

export async function health() {
  try {
    const r = await call('/api/version');
    return { ok: true, ...(await r.json()) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export async function listModels() {
  const r = await call('/api/tags');
  const { models = [] } = await r.json();
  return models.map((m) => ({
    name: m.name,
    size: m.size,
    family: m.details?.family,
    parameterSize: m.details?.parameter_size,
    quantization: m.details?.quantization_level,
    modifiedAt: m.modified_at,
  }));
}

export async function pullModel(name) {
  const r = await call('/api/pull', { model: name, stream: false });
  return r.json();
}

/** Embed an array of strings, batched to keep memory low on small machines. */
export async function embed(texts, model, batchSize = 16) {
  const out = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const input = texts.slice(i, i + batchSize);
    const r = await call('/api/embed', { model, input, truncate: true });
    const { embeddings } = await r.json();
    out.push(...embeddings);
  }
  return out;
}

/** Stream a chat completion; yields content deltas. */
export async function* chatStream({ model, messages, options = {}, signal }) {
  const r = await call(
    '/api/chat',
    { model, messages, stream: true, options, keep_alive: '10m' },
    { signal }
  );
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of r.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.error) throw new Error(msg.error);
      if (msg.message?.content) yield msg.message.content;
      if (msg.done) return;
    }
  }
}

/** Non-streaming helper. */
export async function chat({ model, messages, options = {} }) {
  let text = '';
  for await (const t of chatStream({ model, messages, options })) text += t;
  return text;
}
