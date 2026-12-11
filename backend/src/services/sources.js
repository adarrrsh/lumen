import { db, id, now } from '../db/store.js';
import { crawl } from './crawler.js';
import { indexDocument, saveRawText, deleteDocument, sha } from './ingest.js';
import * as vectors from './vectorStore.js';

/**
 * Web sources are crawled on a schedule so the knowledge base stays current.
 * Pages whose content hash is unchanged are only touched (fetchedAt), changed
 * pages are re-embedded, and pages that disappeared are removed.
 */
const running = new Set();

export function isRunning(sourceId) {
  return running.has(sourceId);
}

export async function refreshSource(sourceId) {
  const source = db.data.sources.find((s) => s.id === sourceId);
  if (!source || running.has(sourceId)) return;
  running.add(sourceId);
  Object.assign(source, { status: 'crawling', lastError: null });
  db.save();
  const seenDocIds = new Set();
  let changed = 0;
  try {
    const { pages, errors } = await crawl(
      { url: source.url, maxDepth: source.maxDepth, maxPages: source.maxPages, sameOrigin: true },
      async (page) => {
        let doc = db.data.documents.find((d) => d.sourceId === source.id && d.url === page.url);
        const hash = sha(page.text);
        const fetchedAt = now();
        if (doc && doc.hash === hash && doc.status === 'ready') {
          doc.fetchedAt = fetchedAt;
          vectors.updateDocMeta(doc.id, { date: doc.modifiedAt || doc.publishedAt || fetchedAt });
          seenDocIds.add(doc.id);
          return;
        }
        if (!doc) {
          doc = { id: id(), type: 'web', scope: 'global', sourceId: source.id, createdAt: fetchedAt, ownerId: source.ownerId };
          db.data.documents.push(doc);
        }
        Object.assign(doc, {
          url: page.url,
          title: page.title?.slice(0, 200) || page.url,
          description: page.description,
          publishedAt: page.publishedAt,
          modifiedAt: page.modifiedAt,
          fetchedAt,
          size: page.text.length,
        });
        seenDocIds.add(doc.id);
        await saveRawText(doc.id, page.text);
        await indexDocument(doc, page.text);
        changed++;
      }
    );
    // Remove pages that no longer exist on the site.
    const stale = db.data.documents.filter((d) => d.sourceId === source.id && !seenDocIds.has(d.id));
    if (pages.length) for (const d of stale) await deleteDocument(d.id);
    Object.assign(source, {
      status: pages.length ? 'ready' : 'error',
      lastError: pages.length ? (errors.length ? `${errors.length} page(s) failed` : null) : errors[0]?.error || 'No readable pages found',
      pageCount: db.data.documents.filter((d) => d.sourceId === source.id).length,
      lastChanged: changed,
    });
  } catch (e) {
    Object.assign(source, { status: 'error', lastError: e.message });
  } finally {
    source.lastRunAt = now();
    source.nextRunAt = source.intervalHours > 0 ? new Date(Date.now() + source.intervalHours * 3600e3).toISOString() : null;
    running.delete(sourceId);
    db.save();
  }
}

/** Check once a minute for sources that are due for a refresh. */
export function startScheduler() {
  // Sources stuck in "crawling" from a previous crash should be retried.
  for (const s of db.data.sources) if (s.status === 'crawling') s.status = 'queued';
  const tick = async () => {
    const due = db.data.sources.filter((s) => s.enabled !== false && s.nextRunAt && new Date(s.nextRunAt) <= new Date());
    for (const s of due) await refreshSource(s.id).catch((e) => console.error('[scheduler]', e));
  };
  setInterval(tick, 60_000).unref();
  setTimeout(tick, 5_000).unref();
  console.log('[scheduler] knowledge refresh scheduler started');
}
