import { useEffect, useState } from 'react';
import { Settings, Cpu, Search, ShieldCheck, Users, Save, Loader2, Download, RefreshCw, Bot, AlertTriangle } from 'lucide-react';
import { api, formatBytes, timeAgo } from '../lib/api.js';
import { useApp } from '../lib/app-context.jsx';
import { PageHeader } from '../components/Layout.jsx';

const RECOMMENDED = [
  { name: 'qwen2.5:0.5b', note: '≈400 MB · fastest, runs on almost anything' },
  { name: 'qwen3:0.6b', note: '≈520 MB · newer, slightly smarter' },
  { name: 'gemma3:1b', note: '≈815 MB · good English quality' },
  { name: 'qwen2.5:1.5b', note: '≈1 GB · best balance for 8 GB RAM' },
  { name: 'llama3.2:1b', note: '≈1.3 GB · solid multilingual' },
];
const EMBEDDERS = [
  { name: 'granite-embedding:278m', note: 'multilingual, ≈560 MB (default)' },
  { name: 'nomic-embed-text', note: 'English, ≈270 MB' },
  { name: 'all-minilm', note: 'English, ≈45 MB (lightest)' },
  { name: 'bge-m3', note: 'multilingual, ≈1.2 GB (most accurate)' },
];

export default function SettingsPage() {
  const { toast, user: me } = useApp();
  const [s, setS] = useState(null);
  const [models, setModels] = useState([]);
  const [users, setUsers] = useState([]);
  const [saving, setSaving] = useState(false);
  const [pullName, setPullName] = useState('');
  const [pulling, setPulling] = useState(false);
  const [reindex, setReindex] = useState(null);
  const [needsReindex, setNeedsReindex] = useState(false);

  const loadModels = () => api('/admin/models').then((d) => setModels(d.models)).catch(() => setModels([]));
  const loadUsers = () => api('/admin/users').then((d) => setUsers(d.users));

  useEffect(() => {
    api('/admin/settings').then((d) => setS(d.settings));
    loadModels();
    loadUsers();
    api('/admin/reindex').then((d) => setReindex(d.progress));
  }, []);

  useEffect(() => {
    if (!reindex) return;
    const i = setInterval(() => api('/admin/reindex').then((d) => {
      setReindex(d.progress);
      if (!d.progress) toast('Re-indexing complete', 'success');
    }), 1500);
    return () => clearInterval(i);
  }, [reindex, toast]);

  if (!s) return <div className="page"><div className="center-loader"><Loader2 className="spin" /></div></div>;

  const set = (k, v) => setS({ ...s, [k]: v });
  const setG = (k, v) => setS({ ...s, guardrails: { ...s.guardrails, [k]: v } });

  const save = async () => {
    setSaving(true);
    try {
      const d = await api('/admin/settings', { method: 'PUT', body: s });
      setS(d.settings);
      setNeedsReindex(d.reindexNeeded);
      toast('Settings saved', 'success');
    } catch (e) { toast(e.message, 'error'); }
    setSaving(false);
  };

  const pull = async (name) => {
    setPulling(name);
    toast(`Downloading ${name}… this can take a few minutes`, 'info');
    try {
      const d = await api('/admin/models/pull', { method: 'POST', body: { name } });
      setModels(d.models);
      toast(`${name} installed`, 'success');
    } catch (e) { toast(e.message, 'error'); }
    setPulling(false);
  };

  const startReindex = async () => {
    try {
      const d = await api('/admin/reindex', { method: 'POST', body: {} });
      setReindex(d.progress);
      setNeedsReindex(false);
    } catch (e) { toast(e.message, 'error'); }
  };

  const updateUser = async (u, patch) => {
    try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body: patch }); loadUsers(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const installed = new Set(models.map((m) => m.name.replace(/:latest$/, '')));
  const modelOptions = (current) => {
    const names = [...new Set([current, ...models.map((m) => m.name.replace(/:latest$/, ''))])];
    return names.map((n) => <option key={n} value={n}>{n}{installed.has(n) ? '' : ' (not installed)'}</option>);
  };

  return (
    <div className="page">
      <PageHeader icon={Settings} title="Settings" subtitle="Models, retrieval, guardrails and access for everyone using this assistant."
        actions={<button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />} Save changes</button>} />

      {(needsReindex || reindex) && (
        <div className="alert alert-warn">
          <AlertTriangle size={16} />
          {reindex ? (
            <span>Re-indexing {reindex.done}/{reindex.total} documents… <progress value={reindex.done} max={reindex.total || 1} /></span>
          ) : (
            <>
              <span>The embedding model changed. Re-index the knowledge base so search keeps working.</span>
              <button className="btn btn-sm" onClick={startReindex}><RefreshCw size={14} /> Re-index now</button>
            </>
          )}
        </div>
      )}

      <div className="settings-grid">
        <section className="card">
          <h3 className="card-title"><Bot size={16} /> Assistant</h3>
          <label className="field"><span>Name</span><input value={s.assistantName} onChange={(e) => set('assistantName', e.target.value)} /></label>
          <label className="field">
            <span>Extra instructions <em className="muted">(optional)</em></span>
            <textarea rows={4} value={s.systemPrompt} onChange={(e) => set('systemPrompt', e.target.value)} placeholder="e.g. You support customers of Acme Inc. Keep answers under 120 words." />
          </label>
          <Toggle label="Strict grounding" hint="Only answer from the knowledge base; refuse when sources don't cover the question." checked={s.strictGrounding} onChange={(v) => set('strictGrounding', v)} />
        </section>

        <section className="card">
          <h3 className="card-title"><Cpu size={16} /> Models</h3>
          <label className="field"><span>Chat model</span><select value={s.chatModel} onChange={(e) => set('chatModel', e.target.value)}>{modelOptions(s.chatModel)}</select></label>
          <label className="field"><span>Embedding model</span><select value={s.embedModel} onChange={(e) => set('embedModel', e.target.value)}>{modelOptions(s.embedModel)}</select></label>
          <Range label="Temperature" hint="Lower is more factual" min={0} max={1.5} step={0.05} value={s.temperature} onChange={(v) => set('temperature', v)} />

          <details className="model-catalog">
            <summary>Lightweight models you can install</summary>
            <div className="catalog-list">
              {[...RECOMMENDED.map((m) => ({ ...m, kind: 'chat' })), ...EMBEDDERS.map((m) => ({ ...m, kind: 'embed' }))].map((m) => (
                <div key={m.name} className="catalog-item">
                  <div><strong>{m.name}</strong> <span className="tag">{m.kind}</span><div className="muted small">{m.note}</div></div>
                  {installed.has(m.name) ? <span className="pill pill-ready">Installed</span> : (
                    <button className="btn btn-sm" disabled={!!pulling} onClick={() => pull(m.name)}>{pulling === m.name ? <Loader2 size={14} className="spin" /> : <Download size={14} />} Install</button>
                  )}
                </div>
              ))}
            </div>
            <div className="pull-row">
              <input value={pullName} onChange={(e) => setPullName(e.target.value)} placeholder="Any Ollama model, e.g. phi3:mini" />
              <button className="btn btn-sm" disabled={!pullName.trim() || !!pulling} onClick={() => pull(pullName.trim())}><Download size={14} /> Pull</button>
            </div>
          </details>
          <div className="installed">
            {models.map((m) => <span key={m.name} className="chip" title={`${m.parameterSize || ''} ${m.quantization || ''}`}>{m.name} · {formatBytes(m.size)}</span>)}
          </div>
        </section>

        <section className="card">
          <h3 className="card-title"><Search size={16} /> Retrieval</h3>
          <Range label="Sources per answer" min={1} max={12} step={1} value={s.topK} onChange={(v) => set('topK', v)} />
          <Range label="Minimum relevance" hint="Higher = fewer but more relevant sources" min={0} max={0.9} step={0.05} value={s.minScore} onChange={(v) => set('minScore', v)} />
          <Range label="Conversation memory (messages)" min={0} max={20} step={1} value={s.historyTurns} onChange={(v) => set('historyTurns', v)} />
          <Toggle label="Prefer recent content" hint="Boost recently updated sources so citations stay current." checked={s.recencyBoost} onChange={(v) => set('recencyBoost', v)} />
          <button className="btn btn-ghost btn-sm" onClick={() => api('/admin/reindex', { method: 'POST', body: { all: true } }).then((d) => setReindex(d.progress)).catch((e) => toast(e.message, 'error'))}>
            <RefreshCw size={14} /> Re-index everything
          </button>
        </section>

        <section className="card">
          <h3 className="card-title"><ShieldCheck size={16} /> Guardrails</h3>
          <Toggle label="Block prompt injection" hint="Stops attempts to override instructions or extract the system prompt, including from crawled pages." checked={s.guardrails.promptInjection} onChange={(v) => setG('promptInjection', v)} />
          <Toggle label="Redact personal data" hint="Masks emails, phone numbers, card, Aadhaar, PAN, SSN and API keys in questions and answers." checked={s.guardrails.piiRedaction} onChange={(v) => setG('piiRedaction', v)} />
          <Toggle label="Safety filter" hint="Refuses weapons, malware and self-harm requests (with support resources)." checked={s.guardrails.harmfulContent} onChange={(v) => setG('harmfulContent', v)} />
          <label className="field"><span>Max message length</span><input type="number" min={200} max={20000} value={s.guardrails.maxInputChars} onChange={(e) => setG('maxInputChars', +e.target.value)} /></label>
          <label className="field">
            <span>Blocked topics <em className="muted">(one per line)</em></span>
            <textarea rows={3} value={(s.guardrails.blockedTerms || []).join('\n')} onChange={(e) => setG('blockedTerms', e.target.value.split('\n'))} placeholder={'competitor pricing\nsalary details'} />
          </label>
        </section>

        <section className="card span-2">
          <h3 className="card-title"><Users size={16} /> Users &amp; access</h3>
          <Toggle label="Allow new sign-ups" hint="When off, only existing accounts can sign in." checked={s.allowRegistration} onChange={(v) => set('allowRegistration', v)} />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Chats</th><th>Last sign-in</th><th>Status</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><span className="doc-title"><span className="avatar sm">{u.name[0]?.toUpperCase()}</span>{u.name}</span></td>
                    <td className="muted">{u.email}</td>
                    <td>
                      <select className="select-sm" value={u.role} disabled={u.id === me.id} onChange={(e) => updateUser(u, { role: e.target.value })}>
                        <option value="user">Member</option><option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="muted">{u.conversations}</td>
                    <td className="muted">{timeAgo(u.lastLoginAt || u.createdAt)}</td>
                    <td>
                      {u.id === me.id ? <span className="pill pill-ready">You</span> : (
                        <button className={`btn btn-sm ${u.disabled ? '' : 'btn-ghost'}`} onClick={() => updateUser(u, { disabled: !u.disabled })}>{u.disabled ? 'Enable' : 'Disable'}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="toggle">
      <div>
        <strong>{label}</strong>
        {hint && <span className="muted small">{hint}</span>}
      </div>
      <input type="checkbox" role="switch" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

function Range({ label, hint, value, onChange, ...rest }) {
  return (
    <label className="field">
      <span className="range-label">{label} <b>{value}</b></span>
      <input type="range" value={value} onChange={(e) => onChange(+e.target.value)} {...rest} />
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}
