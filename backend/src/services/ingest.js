import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import mammoth from 'mammoth';
import * as cheerio from 'cheerio';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { db, getSettings, now } from '../db/store.js';
import { config } from '../config.js';

const TEXT_DIR = path.join(config.dataDir, 'text');
import { embed } from './ollama.js';
import * as vectors from './vectorStore.js';
import { chunkText, textStats } from './text.js';

export const SUPPORTED = ['.pdf', '.docx', '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.html', '.htm', '.xml', '.log', '.rtf'];

export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export async function extractText(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  const buf = await fs.readFile(filePath);
  let text = '';
  let pages;
  switch (ext) {
    case '.pdf': {
      const r = await pdfParse(buf);
      text = r.text;
      pages = r.numpages;
      break;
    }
    case '.docx':
      text = (await mammoth.extractRawText({ buffer: buf })).value;
      break;
    case '.html':
    case '.htm':
      text = htmlToText(buf.toString('utf8')).text;
      break;
    case '.json':
      try { text = JSON.stringify(JSON.parse(buf.toString('utf8')), null, 2); } catch { text = buf.toString('utf8'); }
      break;
    case '.rtf':
      text = buf.toString('utf8').replace(/\\[a-z]+-?\d* ?|[{}]/gi, '');
      break;
    default:
      if (!SUPPORTED.includes(ext)) throw new Error(`Unsupported file type ${ext || '(none)'}`);
      text = buf.toString('utf8');
  }
  text = text.replace(/\u0000/g, '').trim();
  if (!text) throw new Error('No extractable text found (scanned PDFs need OCR first).');
  return { text, pages };
}

/** Convert HTML to readable text with block structure + metadata. */
export function htmlToText(html) {
  const $ = cheerio.load(html);
  const meta = (sel) => $(sel).attr('content');
  const title = ($('meta[property="og:title"]').attr('content') || $('title').first().text() || $('h1').first().text() || '').trim();
  const publishedAt = meta('meta[property="article:published_time"]') || meta('meta[name="date"]') || $('time[datetime]').first().attr('datetime');
  const modifiedAt = meta('meta[property="article:modified_time"]') || meta('meta[property="og:updated_time"]') || meta('meta[name="last-modified"]');
  const description = meta('meta[name="description"]') || meta('meta[property="og:description"]');
  const lang = $('html').attr('lang');

  $('script,style,noscript,svg,iframe,form,nav,footer,header,aside,[role="navigation"],[aria-hidden="true"],.cookie,.ads,.advert').remove();
  const root = $('main').length ? $('main') : $('article').length ? $('article') : $('body');
  const blocks = [];
  root.find('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,td,th,dt,dd,figcaption').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t.length > 1) blocks.push(/^h[1-6]$/.test(el.tagName) ? `\n## ${t}` : t);
  });
  let text = blocks.join('\n\n');
  if (text.length < 200) text = root.text().replace(/\s+/g, ' ').trim();
  return { text, title, publishedAt, modifiedAt, description, lang };
}

/** Chunk, embed and index a document's text. Mutates and saves the doc record. */
export async function indexDocument(doc, text) {
  const settings = getSettings();
  doc.status = 'processing';
  db.save();
  try {
    const chunks = chunkText(text);
    const vecs = await embed(chunks.map((c) => `${doc.title}\n${c}`), settings.embedModel);
    const date = doc.modifiedAt || doc.publishedAt || doc.fetchedAt || doc.createdAt;
    vectors.replaceDoc(
      doc.id,
      chunks.map((t, i) => ({
        id: `${doc.id}:${i}`,
        docId: doc.id,
        index: i,
        scope: doc.scope,
        model: settings.embedModel,
        text: t,
        title: doc.title,
        url: doc.url || null,
        date,
        vec: vecs[i],
      }))
    );
    Object.assign(doc, {
      status: 'ready',
      error: null,
      chunkCount: chunks.length,
      hash: sha(text),
      embedModel: settings.embedModel,
      stats: textStats(text),
      updatedAt: now(),
    });
  } catch (e) {
    doc.status = 'error';
    doc.error = e.cause?.code === 'ECONNREFUSED' ? 'Ollama is not running' : e.message;
    console.error(`[ingest] ${doc.title}:`, e.message);
  }
  db.save();
  return doc;
}

/** Persist the raw text alongside the doc so we can re-index on model change. */
export async function saveRawText(docId, text) {
  await fs.mkdir(TEXT_DIR, { recursive: true });
  await fs.writeFile(path.join(TEXT_DIR, `${docId}.txt`), text);
}

export async function loadRawText(docId) {
  return fs.readFile(path.join(TEXT_DIR, `${docId}.txt`), 'utf8');
}

export async function deleteDocument(docId) {
  vectors.removeDoc(docId);
  const doc = db.data.documents.find((d) => d.id === docId);
  db.data.documents = db.data.documents.filter((d) => d.id !== docId);
  db.save();
  await fs.rm(path.join(TEXT_DIR, `${docId}.txt`), { force: true });
  if (doc?.filePath) await fs.rm(doc.filePath, { force: true });
}
