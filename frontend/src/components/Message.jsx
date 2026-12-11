import { useState } from 'react';
import {
  Copy, Check, ThumbsUp, ThumbsDown, RotateCcw, ShieldAlert, Globe, FileText, StickyNote,
  ExternalLink, ChevronDown, Loader2, AlertCircle, Clock,
} from 'lucide-react';
import Markdown from './Markdown.jsx';
import Logo from './Logo.jsx';
import { timeAgo } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';

const FLAG_LABEL = {
  'prompt-injection': 'Prompt-injection attempt blocked',
  'blocked-term': 'Restricted topic',
  'too-long': 'Message too long',
};

function flagText(f) {
  if (FLAG_LABEL[f]) return FLAG_LABEL[f];
  if (f.startsWith('pii:')) return `Personal data redacted (${f.slice(4)})`;
  if (f.startsWith('pii-out:')) return `Personal data removed from answer (${f.slice(8)})`;
  if (f.startsWith('harmful:')) return 'Safety policy';
  if (f === 'prompt-leak') return 'Configuration leak prevented';
  return f;
}

export function UserMessage({ m }) {
  return (
    <div className="msg msg-user">
      <div className="bubble">{m.content}</div>
      {m.flags?.some((f) => f.startsWith('pii:')) && (
        <div className="guard-note"><ShieldAlert size={13} /> {m.flags.filter((f) => f.startsWith('pii:')).map(flagText).join(' · ')}</div>
      )}
    </div>
  );
}

export function AssistantMessage({ m, onFeedback, onRetry, isLast }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [activeCite, setActiveCite] = useState(null);
  const [showSources, setShowSources] = useState(true);

  const copy = async () => {
    await navigator.clipboard.writeText(m.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const onCite = (n) => {
    setShowSources(true);
    setActiveCite(n);
    setTimeout(() => document.getElementById(`src-${m.id}-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 30);
  };

  const sources = m.sources || [];
  const ordered = [...sources].sort((a, b) => (b.cited === true) - (a.cited === true) || a.n - b.n);

  return (
    <div className={`msg msg-assistant ${m.blocked ? 'blocked' : ''}`}>
      <div className="msg-avatar"><Logo size={26} /></div>
      <div className="msg-body">
        {m.blocked && (
          <div className="guard-banner"><ShieldAlert size={15} /> {m.flags?.map(flagText).join(' · ') || 'Blocked by guardrails'}</div>
        )}

        {m.streaming && !m.content && (
          <div className="phase">
            <Loader2 size={15} className="spin" />
            {m.phase === 'writing' ? t('generating') : t('thinking')}
          </div>
        )}

        {m.error ? (
          <div className="alert alert-error"><AlertCircle size={15} /> {m.error}</div>
        ) : (
          m.content && (
            <div className={`prose ${m.streaming ? 'streaming' : ''}`}>
              <Markdown content={m.content} sources={sources} onCite={onCite} />
            </div>
          )
        )}

        {sources.length > 0 && !m.error && (
          <div className="sources">
            <button className="sources-toggle" onClick={() => setShowSources(!showSources)} aria-expanded={showSources}>
              <ChevronDown size={14} className={showSources ? '' : 'rot'} />
              {t('sources')} <span className="count">{sources.length}</span>
            </button>
            {showSources && (
              <div className="source-grid">
                {ordered.map((s) => (
                  <SourceCard key={s.n} s={s} id={`src-${m.id}-${s.n}`} active={activeCite === s.n} />
                ))}
              </div>
            )}
          </div>
        )}

        {!m.streaming && !m.error && m.content && (
          <div className="msg-actions">
            <button className="icon-btn" onClick={copy} title={copied ? t('copied') : t('copy')} aria-label={t('copy')}>{copied ? <Check size={15} /> : <Copy size={15} />}</button>
            {!m.blocked && (
              <>
                <button className={`icon-btn ${m.feedback === 'up' ? 'on' : ''}`} onClick={() => onFeedback(m, 'up')} aria-label="Helpful"><ThumbsUp size={15} /></button>
                <button className={`icon-btn ${m.feedback === 'down' ? 'on' : ''}`} onClick={() => onFeedback(m, 'down')} aria-label="Not helpful"><ThumbsDown size={15} /></button>
              </>
            )}
            {isLast && <button className="icon-btn" onClick={onRetry} title={t('regenerate')} aria-label={t('regenerate')}><RotateCcw size={15} /></button>}
            {m.latencyMs && <span className="meta-small">{(m.latencyMs / 1000).toFixed(1)}s · {m.model}</span>}
          </div>
        )}
        {m.error && isLast && (
          <div className="msg-actions"><button className="btn btn-ghost btn-sm" onClick={onRetry}><RotateCcw size={14} /> {t('regenerate')}</button></div>
        )}
      </div>
    </div>
  );
}

function SourceCard({ s, id, active }) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  const Icon = s.type === 'web' ? Globe : s.type === 'note' ? StickyNote : FileText;
  let host = '';
  try { host = s.url ? new URL(s.url).hostname.replace(/^www\./, '') : ''; } catch {}
  const fresh = s.updatedAt && Date.now() - new Date(s.updatedAt).getTime() < 7 * 86400e3;

  return (
    <div id={id} className={`source-card ${active ? 'active' : ''} ${s.cited ? 'cited' : ''}`}>
      <button className="source-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="source-n">{s.n}</span>
        <Icon size={15} className="source-icon" />
        <span className="source-title">{s.title}</span>
      </button>
      <div className="source-meta">
        {host && <span>{host}</span>}
        <span className={fresh ? 'fresh' : ''}><Clock size={11} /> {t('updated')} {timeAgo(s.updatedAt)}</span>
        <span className="relevance" title={`Relevance ${Math.round(s.score * 100)}%`}>
          <i style={{ width: `${Math.min(100, Math.round(s.score * 100))}%` }} />
        </span>
        {s.url && (
          <a href={s.url} target="_blank" rel="noreferrer noopener" aria-label="Open source"><ExternalLink size={12} /></a>
        )}
      </div>
      {(open || active) && s.passages?.length > 0 && (
        <blockquote className="source-passage">{s.passages[0]}{s.passages[0].length >= 600 ? '…' : ''}</blockquote>
      )}
    </div>
  );
}
