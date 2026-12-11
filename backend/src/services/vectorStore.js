import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

/**
 * Lightweight in-process vector index persisted to disk.
 * Vectors are L2-normalised Float32Arrays so similarity is a dot product.
 * Comfortable up to ~100k chunks on a laptop; no external DB required.
 */
const FILE = path.join(config.dataDir, 'vectors.json');
let chunks = []; // { id, docId, scope, model, text, title, url, updatedAt, vec: Float32Array }
let timer = null;

function normalize(v) {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

export function load() {
  if (!fs.existsSync(FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    chunks = raw.map((c) => ({ ...c, vec: Float32Array.from(c.vec) }));
    console.log(`[vectors] loaded ${chunks.length} chunks`);
  } catch (e) {
    console.error('[vectors] failed to load index:', e.message);
  }
}

function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(chunks.map((c) => ({ ...c, vec: Array.from(c.vec, (x) => +x.toFixed(6)) })))
    );
    fs.renameSync(tmp, FILE);
  }, 500);
}

export function replaceDoc(docId, items) {
  chunks = chunks.filter((c) => c.docId !== docId);
  for (const it of items) chunks.push({ ...it, vec: normalize(it.vec) });
  persist();
}

export function removeDoc(docId) {
  const before = chunks.length;
  chunks = chunks.filter((c) => c.docId !== docId);
  if (chunks.length !== before) persist();
}

export function updateDocMeta(docId, meta) {
  for (const c of chunks) if (c.docId === docId) Object.assign(c, meta);
  persist();
}

export function docChunks(docId) {
  return chunks.filter((c) => c.docId === docId).sort((a, b) => a.index - b.index);
}

export function stats() {
  const models = {};
  for (const c of chunks) models[c.model] = (models[c.model] || 0) + 1;
  return { chunks: chunks.length, models };
}

/** Return the top `k` chunks by cosine similarity that pass `filter`. */
export function search(queryVec, { k = 10, filter = () => true } = {}) {
  const q = normalize(queryVec);
  const scored = [];
  for (const c of chunks) {
    if (!filter(c) || c.vec.length !== q.length) continue;
    let s = 0;
    for (let i = 0; i < q.length; i++) s += q[i] * c.vec[i];
    scored.push({ chunk: c, score: s });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}
