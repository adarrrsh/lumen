import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  ArrowUp, Square, Paperclip, Globe2, FileText, X, Loader2, AlertCircle, Sparkles, ListChecks,
  ListTree, Upload, BookOpen, Languages, ShieldCheck, Newspaper,
} from 'lucide-react';
import { api, stream, formatBytes } from '../lib/api.js';
import { useApp } from '../lib/app-context.jsx';
import { useI18n, RESPONSE_LANGUAGES } from '../lib/i18n.jsx';
import { UserMessage, AssistantMessage } from '../components/Message.jsx';
import Logo from '../components/Logo.jsx';

const SUGGESTIONS = [
  { icon: BookOpen, title: 'Summarize the knowledge base', prompt: 'Give me an overview of the main topics covered in the knowledge base.' },
  { icon: Newspaper, title: "What's new?", prompt: 'What are the most recent updates in the knowledge base?' },
  { icon: Languages, title: 'Ask in any language', prompt: '¿Qué información tienes disponible?' },
  { icon: ShieldCheck, title: 'Policies & procedures', prompt: 'What policies or procedures are documented?' },
];

export default function ChatPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { reloadConversations } = useOutletContext();
  const { user, toast } = useApp();
  const { t, lang: uiLang } = useI18n();

  const [messages, setMessages] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [respLang, setRespLang] = useState(() => localStorage.getItem('lumen_resp_lang') || 'auto');
  const [maxChars, setMaxChars] = useState(4000);

  const skipLoad = useRef(null);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const stickRef = useRef(true);
  const fileRef = useRef(null);
  const taRef = useRef(null);

  useEffect(() => { api('/config').then((c) => setMaxChars(c.maxInputChars)).catch(() => {}); }, []);
  useEffect(() => localStorage.setItem('lumen_resp_lang', respLang), [respLang]);

  // Load conversation when the route changes.
  useEffect(() => {
    // A chat we just created ourselves: keep the in-flight stream and local state.
    if (id && skipLoad.current === id) { skipLoad.current = null; return; }
    abortRef.current?.abort();
    if (!id) { setMessages([]); setDocuments([]); return; }
    setLoading(true);
    api(`/conversations/${id}`)
      .then((d) => { setMessages(d.messages); setDocuments(d.documents); stickRef.current = true; })
      .catch((e) => { toast(e.message, 'error'); nav('/'); })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Auto-scroll while streaming unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
  }, [input]);

  // Poll while attached documents are still processing.
  useEffect(() => {
    if (!id || !documents.some((d) => d.status === 'processing')) return;
    const i = setInterval(() => api(`/conversations/${id}`).then((d) => setDocuments(d.documents)).catch(() => {}), 2000);
    return () => clearInterval(i);
  }, [id, documents]);

  const ensureConversation = async () => {
    if (id) return id;
    const { conversation } = await api('/conversations', { method: 'POST' });
    skipLoad.current = conversation.id;
    nav(`/c/${conversation.id}`, { replace: true });
    return conversation.id;
  };

  const send = useCallback(async (content, extra = {}) => {
    const text = content.trim();
    if (!text || busy) return;
    setBusy(true);
    setInput('');
    stickRef.current = true;
    const tempUser = { id: `tmp-u-${Date.now()}`, role: 'user', content: text };
    const tempBot = { id: `tmp-a-${Date.now()}`, role: 'assistant', content: '', sources: [], streaming: true, phase: 'searching' };
    setMessages((m) => [...m, tempUser, tempBot]);
    const patchBot = (fn) => setMessages((m) => m.map((x) => (x.id === tempBot.id ? { ...x, ...fn(x) } : x)));

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const convId = await ensureConversation();
      const language = respLang === 'auto' && extra.mode === 'analyze' ? uiLang : respLang;
      await stream(`/conversations/${convId}/messages`, { content: text, language, ...extra }, {
        signal: controller.signal,
        onEvent: (ev, data) => {
          if (ev === 'user') setMessages((m) => m.map((x) => (x.id === tempUser.id ? data.message : x)));
          else if (ev === 'meta') patchBot(() => ({ sources: data.sources, phase: 'writing' }));
          else if (ev === 'token') patchBot((x) => ({ content: x.content + data.t }));
          else if (ev === 'done') setMessages((m) => m.map((x) => (x.id === tempBot.id ? data.message : x)));
          else if (ev === 'error') patchBot(() => ({ streaming: false, error: data.error }));
        },
      });
      reloadConversations();
    } catch (e) {
      if (e.name === 'AbortError') patchBot((x) => ({ streaming: false, content: x.content ? `${x.content}\n\n_(stopped)_` : '_(stopped)_' }));
      else patchBot(() => ({ streaming: false, error: e.message }));
    } finally {
      setBusy(false);
      abortRef.current = null;
      taRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, id, respLang, uiLang]);

  const stop = () => abortRef.current?.abort();

  const retry = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    const idx = messages.lastIndexOf(lastUser);
    setMessages((m) => m.slice(0, idx));
    send(lastUser.content, lastUser.mode === 'analyze' ? { mode: 'analyze', docId: lastUser.docId } : {});
  };

  const feedback = async (m, value) => {
    const v = m.feedback === value ? null : value;
    setMessages((all) => all.map((x) => (x.id === m.id ? { ...x, feedback: v } : x)));
    await api(`/conversations/${id}/messages/${m.id}/feedback`, { method: 'POST', body: { value: v } }).catch(() => {});
  };

  const uploadFiles = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const convId = await ensureConversation();
      const form = new FormData();
      for (const f of files) form.append('files', f);
      const { documents: docs } = await api(`/conversations/${convId}/files`, { method: 'POST', form });
      setDocuments((d) => [...d, ...docs]);
      const failed = docs.filter((d) => d.status === 'error');
      if (failed.length) toast(`${failed[0].title}: ${failed[0].error}`, 'error');
      else toast(`${docs.length} file${docs.length > 1 ? 's' : ''} ready for questions`, 'success');
      reloadConversations();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeDoc = async (doc) => {
    await api(`/conversations/${id}/files/${doc.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'error'));
    setDocuments((d) => d.filter((x) => x.id !== doc.id));
  };

  const analyze = (doc, kind) => {
    const prompts = {
      summarize: `Summarize the document "${doc.title}" in a few short paragraphs.`,
      points: `List the key points of the document "${doc.title}" as bullet points.`,
      actions: `Extract any action items, deadlines, numbers and decisions from "${doc.title}".`,
    };
    send(prompts[kind], { mode: 'analyze', docId: doc.id });
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    uploadFiles([...e.dataTransfer.files]);
  };

  const empty = !loading && messages.length === 0;
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');

  return (
    <div
      className="chat"
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="drop-overlay"><Upload size={28} /><p>Drop files to analyse them in this chat</p></div>
      )}

      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        {loading && <div className="center-loader"><Loader2 className="spin" /></div>}

        {empty && (
          <div className="welcome">
            <Logo size={52} />
            <h1>{t('greeting')}</h1>
            <p className="muted">{t('greetingSub')}</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s.title} className="suggestion" onClick={() => send(s.prompt)}>
                  <s.icon size={18} />
                  <strong>{s.title}</strong>
                  <span>{s.prompt}</span>
                </button>
              ))}
            </div>
            {user.role === 'admin' && (
              <p className="hint">Tip: add files and websites in <a href="/knowledge" onClick={(e) => { e.preventDefault(); nav('/knowledge'); }}>Knowledge base</a> to ground answers.</p>
            )}
          </div>
        )}

        <div className="thread">
          {messages.map((m) =>
            m.role === 'user' ? (
              <UserMessage key={m.id} m={m} />
            ) : (
              <AssistantMessage key={m.id} m={m} onFeedback={feedback} onRetry={retry} isLast={m === lastAssistant && !busy} />
            )
          )}
        </div>
      </div>

      <div className="composer-wrap">
        {documents.length > 0 && (
          <div className="attachments">
            {documents.map((d) => (
              <AttachmentCard key={d.id} d={d} onRemove={() => removeDoc(d)} onAnalyze={(k) => analyze(d, k)} disabled={busy} />
            ))}
          </div>
        )}

        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <textarea
            ref={taRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('placeholder')}
            aria-label={t('placeholder')}
            maxLength={maxChars}
            autoFocus
          />
          <div className="composer-bar">
            <div className="composer-left">
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => uploadFiles([...e.target.files])}
                accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.xml,.log,.rtf" />
              <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} disabled={uploading} title={t('attach')} aria-label={t('attach')}>
                {uploading ? <Loader2 size={18} className="spin" /> : <Paperclip size={18} />}
              </button>
              <label className="lang-select" title={t('responseLanguage')}>
                <Globe2 size={15} />
                <select value={respLang} onChange={(e) => setRespLang(e.target.value)} aria-label={t('responseLanguage')}>
                  {RESPONSE_LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
            </div>
            <div className="composer-right">
              {input.length > maxChars * 0.8 && <span className="char-count">{input.length}/{maxChars}</span>}
              {busy ? (
                <button type="button" className="send-btn stop" onClick={stop} aria-label={t('stop')} title={t('stop')}><Square size={14} fill="currentColor" /></button>
              ) : (
                <button className="send-btn" disabled={!input.trim()} aria-label={t('send')} title={t('send')}><ArrowUp size={18} /></button>
              )}
            </div>
          </div>
        </form>
        <p className="disclaimer">{t('disclaimer')}</p>
      </div>
    </div>
  );
}

function AttachmentCard({ d, onRemove, onAnalyze, disabled }) {
  const { t } = useI18n();
  const ready = d.status === 'ready';
  return (
    <div className={`attachment ${d.status}`}>
      <div className="attachment-head">
        <div className="file-badge"><FileText size={16} /></div>
        <div className="attachment-info">
          <strong title={d.title}>{d.title}</strong>
          <span>
            {d.status === 'processing' && <><Loader2 size={11} className="spin" /> Analysing…</>}
            {d.status === 'error' && <><AlertCircle size={11} /> {d.error}</>}
            {ready && [
              formatBytes(d.size),
              d.pages && `${d.pages} pages`,
              d.stats && `${d.stats.words.toLocaleString()} words`,
              d.stats && `~${d.stats.readingMinutes} min read`,
              d.stats?.language?.toUpperCase(),
            ].filter(Boolean).join(' · ')}
          </span>
        </div>
        <button className="icon-btn" onClick={onRemove} aria-label="Remove file"><X size={14} /></button>
      </div>
      {ready && (
        <>
          {d.stats?.keywords?.length > 0 && (
            <div className="keywords">{d.stats.keywords.slice(0, 6).map((k) => <span key={k}>{k}</span>)}</div>
          )}
          <div className="attachment-actions">
            <button disabled={disabled} onClick={() => onAnalyze('summarize')}><Sparkles size={13} /> {t('summarize')}</button>
            <button disabled={disabled} onClick={() => onAnalyze('points')}><ListTree size={13} /> {t('keyPoints')}</button>
            <button disabled={disabled} onClick={() => onAnalyze('actions')}><ListChecks size={13} /> {t('actionItems')}</button>
          </div>
        </>
      )}
    </div>
  );
}
