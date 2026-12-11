import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Database, UploadCloud, FileText, Globe, StickyNote, Trash2, RefreshCw, Loader2, CheckCircle2, AlertCircle,
  Clock, Plus, ExternalLink, Layers, Link2, Pause, Play, ChevronDown,
} from 'lucide-react';
import { api, timeAgo, formatBytes } from '../lib/api.js';
import { useApp } from '../lib/app-context.jsx';
import { PageHeader } from '../components/Layout.jsx';

const INTERVALS = [[0, 'Manual only'], [1, 'Every hour'], [6, 'Every 6 hours'], [12, 'Every 12 hours'], [24, 'Daily'], [168, 'Weekly']];

export default function KnowledgePage() {
  const [tab, setTab] = useState('files');
  const [stats, setStats] = useState(null);
  const loadStats = useCallback(() => api('/kb/stats').then(setStats).catch(() => {}), []);
  useEffect(() => { loadStats(); }, [loadStats]);

  return (
    <div className="page">
      <PageHeader icon={Database} title="Knowledge base" subtitle="Everything the assistant can cite. Files are indexed locally; websites are re-crawled on a schedule so answers stay current." />

      <div className="stat-row">
        <Stat label="Documents" value={stats?.documents} icon={Layers} />
        <Stat label="Files" value={stats?.files} icon={FileText} />
        <Stat label="Web pages" value={stats?.webPages} icon={Globe} />
        <Stat label="Indexed chunks" value={stats?.chunks} icon={Database} />
        <Stat label="Last update" value={stats?.lastUpdated ? timeAgo(stats.lastUpdated) : '—'} icon={Clock} />
      </div>

      <div className="tabs" role="tablist">
        {[['files', 'Files', FileText], ['web', 'Websites', Globe], ['notes', 'Notes', StickyNote]].map(([k, label, I]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            <I size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === 'files' && <FilesTab onChange={loadStats} />}
      {tab === 'web' && <WebTab onChange={loadStats} />}
      {tab === 'notes' && <NotesTab onChange={loadStats} />}
    </div>
  );
}

function Stat({ label, value, icon: I }) {
  return (
    <div className="stat">
      <div className="stat-icon"><I size={16} /></div>
      <div>
        <div className="stat-value">{value ?? '—'}</div>
        <div className="stat-label">{label}</div>
      </div>
    </div>
  );
}

function StatusPill({ status, error }) {
  const map = {
    ready: [CheckCircle2, 'Indexed'], processing: [Loader2, 'Indexing'], error: [AlertCircle, 'Failed'],
    crawling: [Loader2, 'Crawling'], queued: [Clock, 'Queued'],
  };
  const [I, label] = map[status] || [Clock, status];
  return (
    <span className={`pill pill-${status}`} title={error || ''}>
      <I size={12} className={['processing', 'crawling'].includes(status) ? 'spin' : ''} /> {label}
    </span>
  );
}

function useDocs(type, onChange) {
  const [docs, setDocs] = useState(null);
  const load = useCallback(() => api(`/kb/documents?type=${type}`).then((d) => setDocs(d.documents)).catch(() => setDocs([])), [type]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!docs?.some((d) => d.status === 'processing')) return;
    const i = setInterval(() => { load(); onChange(); }, 2000);
    return () => clearInterval(i);
  }, [docs, load, onChange]);
  return [docs, load];
}

function DocActions({ d, reload, onChange }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const reindex = async () => {
    setBusy(true);
    try { await api(`/kb/documents/${d.id}/reindex`, { method: 'POST' }); toast('Re-indexed', 'success'); }
    catch (e) { toast(e.message, 'error'); }
    setBusy(false);
    reload();
  };
  const remove = async () => {
    if (!confirm(`Remove "${d.title}" from the knowledge base?`)) return;
    await api(`/kb/documents/${d.id}`, { method: 'DELETE' });
    toast('Removed', 'success');
    reload();
    onChange();
  };
  return (
    <div className="row-actions">
      <button className="icon-btn" onClick={reindex} disabled={busy} title="Re-index" aria-label="Re-index">
        <RefreshCw size={15} className={busy ? 'spin' : ''} />
      </button>
      <button className="icon-btn danger" onClick={remove} title="Delete" aria-label="Delete"><Trash2 size={15} /></button>
    </div>
  );
}

function FilesTab({ onChange }) {
  const { toast } = useApp();
  const [docs, load] = useDocs('file', onChange);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef(null);

  const upload = async (files) => {
    if (!files.length) return;
    setUploading(true);
    const form = new FormData();
    for (const f of files) form.append('files', f);
    try {
      await api('/kb/documents', { method: 'POST', form });
      toast(`Uploading ${files.length} file${files.length > 1 ? 's' : ''} — indexing in background`, 'success');
      load();
      onChange();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <section className="card">
      <div
        className={`dropzone ${drag ? 'drag' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload([...e.dataTransfer.files]); }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
      >
        <input ref={inputRef} type="file" multiple hidden onChange={(e) => upload([...e.target.files])}
          accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.xml,.log,.rtf" />
        {uploading ? <Loader2 size={30} className="spin" /> : <UploadCloud size={30} />}
        <strong>Drop files here or click to browse</strong>
        <span className="muted">PDF, Word, Markdown, text, CSV, JSON, HTML · up to 10 files at once</span>
      </div>

      <DocTable docs={docs} empty="No files yet. Upload documents to start building your knowledge base." reload={load} onChange={onChange}
        cols={(d) => [
          <span className="doc-title"><FileText size={15} /> <span>{d.title}</span></span>,
          <StatusPill status={d.status} error={d.error} />,
          <span className="muted">{formatBytes(d.size)}{d.pages ? ` · ${d.pages}p` : ''}</span>,
          <span className="muted">{d.chunkCount ?? '—'}</span>,
          <span className="muted">{timeAgo(d.updatedAt || d.createdAt)}</span>,
        ]}
        heads={['Name', 'Status', 'Size', 'Chunks', 'Updated']}
      />
    </section>
  );
}

function DocTable({ docs, heads, cols, empty, reload, onChange }) {
  if (!docs) return <div className="center-loader"><Loader2 className="spin" /></div>;
  if (!docs.length) return <p className="empty">{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr>{heads.map((h) => <th key={h}>{h}</th>)}<th /></tr></thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              {cols(d).map((c, i) => <td key={i}>{c}</td>)}
              <td><DocActions d={d} reload={reload} onChange={onChange} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WebTab({ onChange }) {
  const { toast } = useApp();
  const [sources, setSources] = useState(null);
  const [form, setForm] = useState({ url: '', name: '', maxDepth: 1, maxPages: 15, intervalHours: 24 });
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => api('/kb/sources').then((d) => setSources(d.sources)).catch(() => setSources([])), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!sources?.some((s) => s.running || s.status === 'crawling' || s.status === 'queued')) return;
    const i = setInterval(() => { load(); onChange(); }, 2500);
    return () => clearInterval(i);
  }, [sources, load, onChange]);

  const add = async (e) => {
    e.preventDefault();
    setAdding(true);
    try {
      let url = form.url.trim();
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      await api('/kb/sources', { method: 'POST', body: { ...form, url } });
      toast('Source added — crawling started', 'success');
      setForm({ ...form, url: '', name: '' });
      load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setAdding(false);
    }
  };

  return (
    <>
      <section className="card">
        <h3 className="card-title"><Link2 size={16} /> Add a website</h3>
        <form className="source-form" onSubmit={add}>
          <label className="field grow">
            <span>URL</span>
            <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://docs.example.com/guide" required />
          </label>
          <label className="field">
            <span>Name (optional)</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Product docs" />
          </label>
          <label className="field small">
            <span>Link depth</span>
            <select value={form.maxDepth} onChange={(e) => setForm({ ...form, maxDepth: +e.target.value })}>
              <option value={0}>This page only</option><option value={1}>1 level</option><option value={2}>2 levels</option><option value={3}>3 levels</option>
            </select>
          </label>
          <label className="field small">
            <span>Max pages</span>
            <input type="number" min={1} max={200} value={form.maxPages} onChange={(e) => setForm({ ...form, maxPages: +e.target.value })} />
          </label>
          <label className="field small">
            <span>Auto-refresh</span>
            <select value={form.intervalHours} onChange={(e) => setForm({ ...form, intervalHours: +e.target.value })}>
              {INTERVALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <button className="btn btn-primary" disabled={adding || !form.url.trim()}>
            {adding ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} Add &amp; crawl
          </button>
        </form>
        <p className="muted small">Crawls stay on the same site, respect robots.txt and never reach private network addresses.</p>
      </section>

      {!sources ? <div className="center-loader"><Loader2 className="spin" /></div> : !sources.length ? (
        <p className="empty">No websites yet. Add one above to keep your knowledge base in sync with the web.</p>
      ) : (
        <div className="source-list">{sources.map((s) => <SourceRow key={s.id} s={s} reload={load} onChange={onChange} />)}</div>
      )}
    </>
  );
}

function SourceRow({ s, reload, onChange }) {
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState(null);
  const running = s.running || s.status === 'crawling';

  useEffect(() => {
    if (!open) return;
    api('/kb/documents?type=web').then((d) => setPages(d.documents.filter((x) => x.sourceId === s.id)));
  }, [open, s.id, s.pageCount, s.lastRunAt]);

  const refresh = async () => {
    try { await api(`/kb/sources/${s.id}/refresh`, { method: 'POST' }); toast('Refreshing…', 'info'); reload(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const toggle = async () => { await api(`/kb/sources/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } }); reload(); };
  const setInterval_ = async (h) => { await api(`/kb/sources/${s.id}`, { method: 'PATCH', body: { intervalHours: h } }); reload(); };
  const remove = async () => {
    if (!confirm(`Remove ${s.name} and its ${s.pageCount || 0} pages?`)) return;
    await api(`/kb/sources/${s.id}`, { method: 'DELETE' });
    toast('Source removed', 'success');
    reload();
    onChange();
  };

  return (
    <div className="card source-row">
      <div className="source-row-main">
        <div className="favicon"><Globe size={18} /></div>
        <div className="source-row-info">
          <div className="source-row-title">
            <strong>{s.name}</strong>
            <StatusPill status={running ? 'crawling' : s.status} error={s.lastError} />
            {!s.enabled && <span className="pill">Paused</span>}
          </div>
          <a href={s.url} target="_blank" rel="noreferrer" className="muted small link-muted">{s.url} <ExternalLink size={11} /></a>
          <div className="source-row-meta">
            <span><Layers size={12} /> {s.pageCount || 0} pages</span>
            <span><Clock size={12} /> Crawled {timeAgo(s.lastRunAt)}</span>
            {s.enabled && s.nextRunAt && <span><RefreshCw size={12} /> Next {timeAgo(s.nextRunAt)}</span>}
            {s.lastChanged !== undefined && s.lastRunAt && <span>{s.lastChanged} changed last run</span>}
            {s.lastError && <span className="text-error"><AlertCircle size={12} /> {s.lastError}</span>}
          </div>
        </div>
        <div className="row-actions">
          <select className="select-sm" value={s.intervalHours} onChange={(e) => setInterval_(+e.target.value)} aria-label="Refresh interval">
            {INTERVALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button className="icon-btn" onClick={refresh} disabled={running} title="Refresh now" aria-label="Refresh now"><RefreshCw size={15} className={running ? 'spin' : ''} /></button>
          <button className="icon-btn" onClick={toggle} title={s.enabled ? 'Pause schedule' : 'Resume schedule'} aria-label="Toggle schedule">{s.enabled ? <Pause size={15} /> : <Play size={15} />}</button>
          <button className="icon-btn danger" onClick={remove} title="Delete" aria-label="Delete"><Trash2 size={15} /></button>
          <button className="icon-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Show pages"><ChevronDown size={15} className={open ? 'rot180' : ''} /></button>
        </div>
      </div>
      {open && (
        <div className="pages-list">
          {!pages ? <Loader2 className="spin" size={16} /> : !pages.length ? <p className="muted small">No pages indexed yet.</p> : pages.map((p) => (
            <div key={p.id} className="page-item">
              <StatusPill status={p.status} error={p.error} />
              <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a>
              <span className="muted small">{p.modifiedAt ? `modified ${timeAgo(p.modifiedAt)}` : `fetched ${timeAgo(p.fetchedAt)}`}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NotesTab({ onChange }) {
  const { toast } = useApp();
  const [docs, load] = useDocs('note', onChange);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/kb/notes', { method: 'POST', body: { title, content } });
      toast('Note added to knowledge base', 'success');
      setTitle(''); setContent('');
      load(); onChange();
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  };

  return (
    <>
      <section className="card">
        <h3 className="card-title"><StickyNote size={16} /> Quick note</h3>
        <p className="muted small">Paste FAQs, announcements or policies directly. Great for facts that change often.</p>
        <form onSubmit={save} className="note-form">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title, e.g. Holiday schedule 2026" required />
          <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={6} placeholder="Write or paste content (Markdown supported)…" required />
          <button className="btn btn-primary" disabled={busy || !title.trim() || !content.trim()}>{busy ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} Add note</button>
        </form>
      </section>
      <section className="card">
        <DocTable docs={docs} empty="No notes yet." reload={load} onChange={onChange}
          heads={['Title', 'Status', 'Chunks', 'Updated']}
          cols={(d) => [
            <span className="doc-title"><StickyNote size={15} /> <span>{d.title}</span></span>,
            <StatusPill status={d.status} error={d.error} />,
            <span className="muted">{d.chunkCount ?? '—'}</span>,
            <span className="muted">{timeAgo(d.updatedAt || d.createdAt)}</span>,
          ]}
        />
      </section>
    </>
  );
}
