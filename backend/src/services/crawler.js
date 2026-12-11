import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from '../config.js';
import { htmlToText } from './ingest.js';

const UA = 'LumenRAG-Crawler/1.0 (+local knowledge base)';
const MAX_BYTES = 3 * 1024 * 1024;
const SKIP_EXT = /\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|zip|gz|tar|rar|7z|mp[34]|mov|avi|woff2?|ttf|eot|exe|dmg|pdf|docx?|xlsx?|pptx?)(\?|$)/i;

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

/** SSRF protection: only public http(s) hosts unless explicitly allowed. */
export async function assertSafeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('Invalid URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http(s) URLs are allowed');
  if (config.allowPrivateCrawl) return u;
  if (u.hostname === 'localhost' || u.hostname.endsWith('.local') || u.hostname.endsWith('.internal')) {
    throw new Error('Private/internal hosts are blocked');
  }
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true });
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Private/internal hosts are blocked');
  return u;
}

async function safeFetch(url, { timeout = 15000 } = {}) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    await assertSafeUrl(current);
    const res = await fetch(current, {
      redirect: 'manual',
      headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' },
      signal: AbortSignal.timeout(timeout),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new Error('Too many redirects');
}

async function readLimited(res) {
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { reader.cancel(); break; }
    parts.push(value);
  }
  return Buffer.concat(parts).toString('utf8');
}

async function robotsRules(origin) {
  try {
    const { res } = await safeFetch(`${origin}/robots.txt`, { timeout: 5000 });
    if (!res.ok) return [];
    const txt = await res.text();
    const rules = [];
    let applies = false;
    for (const line of txt.split('\n')) {
      const [k, ...rest] = line.split(':');
      const key = k.trim().toLowerCase();
      const val = rest.join(':').split('#')[0].trim();
      if (key === 'user-agent') applies = val === '*' || /lumen/i.test(val);
      else if (applies && key === 'disallow' && val) rules.push(val);
    }
    return rules;
  } catch {
    return [];
  }
}

export async function fetchPage(url) {
  const { res, finalUrl } = await safeFetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (!/text\/html|text\/plain|application\/xhtml/.test(type)) throw new Error(`Unsupported content-type ${type}`);
  const body = await readLimited(res);
  const lastModified = res.headers.get('last-modified');
  if (type.includes('text/plain')) {
    return { url: finalUrl, title: new URL(finalUrl).pathname, text: body, links: [], modifiedAt: lastModified ? new Date(lastModified).toISOString() : null };
  }
  const parsed = htmlToText(body);
  const cheerio = await import('cheerio');
  const $ = cheerio.load(body);
  const links = new Set();
  $('a[href]').each((_, a) => {
    try {
      const href = new URL($(a).attr('href'), finalUrl);
      href.hash = '';
      if (['http:', 'https:'].includes(href.protocol) && !SKIP_EXT.test(href.pathname)) links.add(href.href);
    } catch {}
  });
  const toIso = (d) => { const t = d && new Date(d); return t && !isNaN(t) ? t.toISOString() : null; };
  return {
    url: finalUrl,
    title: parsed.title || finalUrl,
    text: parsed.text,
    description: parsed.description,
    publishedAt: toIso(parsed.publishedAt),
    modifiedAt: toIso(parsed.modifiedAt) || toIso(lastModified),
    links: [...links],
  };
}

/**
 * Breadth-first crawl bounded by depth/page count, same-origin by default,
 * honouring robots.txt Disallow rules. Calls onPage for every page fetched.
 */
export async function crawl({ url, maxDepth = 1, maxPages = 20, sameOrigin = true, pathPrefix }, onPage) {
  const start = await assertSafeUrl(url);
  const origin = start.origin;
  const disallow = await robotsRules(origin);
  const allowed = (u) => {
    const p = new URL(u);
    if (sameOrigin && p.origin !== origin) return false;
    if (pathPrefix && !p.pathname.startsWith(pathPrefix)) return false;
    return !disallow.some((d) => p.pathname.startsWith(d));
  };
  const seen = new Set([start.href]);
  const queue = [{ url: start.href, depth: 0 }];
  const results = [];
  const errors = [];
  while (queue.length && results.length < maxPages) {
    const { url: next, depth } = queue.shift();
    if (!allowed(next) && next !== start.href) continue;
    try {
      const page = await fetchPage(next);
      if (page.text && page.text.length > 50) {
        results.push(page);
        await onPage?.(page);
      }
      if (depth < maxDepth) {
        for (const l of page.links) {
          if (!seen.has(l) && allowed(l)) { seen.add(l); queue.push({ url: l, depth: depth + 1 }); }
        }
      }
    } catch (e) {
      errors.push({ url: next, error: e.message });
    }
    await new Promise((r) => setTimeout(r, 300)); // be polite
  }
  return { pages: results, errors };
}
