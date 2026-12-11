import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  Plus, MessageSquare, Database, Settings, LogOut, Search, Sun, Moon, Monitor, PanelLeftClose, PanelLeft,
  Pin, PinOff, Trash2, Pencil, MoreHorizontal, Check, X, AlertTriangle,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app-context.jsx';
import { useI18n } from '../lib/i18n.jsx';
import Logo from './Logo.jsx';

export default function Layout() {
  const { user, logout, theme, setTheme, toast } = useApp();
  const { t } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const [conversations, setConversations] = useState([]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(() => window.innerWidth > 900);
  const [health, setHealth] = useState(null);

  const reload = useCallback(() => api('/conversations').then((d) => setConversations(d.conversations)).catch(() => {}), []);
  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    const check = () => fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => setHealth({ ok: false }));
    check();
    const i = setInterval(check, 30000);
    return () => clearInterval(i);
  }, []);

  useEffect(() => { if (window.innerWidth <= 900) setOpen(false); }, [loc.pathname]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => !q || c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const groups = useMemo(() => {
    const today = new Date().toDateString();
    const g = { pinned: [], today: [], earlier: [] };
    for (const c of filtered) {
      if (c.pinned) g.pinned.push(c);
      else if (new Date(c.updatedAt).toDateString() === today) g.today.push(c);
      else g.earlier.push(c);
    }
    return g;
  }, [filtered]);

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const nextTheme = { system: 'light', light: 'dark', dark: 'system' }[theme];

  const problem = health && (!health.ollama?.ok
    ? <>Ollama is not running. Start it with <code>ollama serve</code>.</>
    : !health.chatModel?.installed
      ? <>Chat model <b>{health.chatModel.name}</b> is not installed. Run <code>ollama pull {health.chatModel.name}</code>.</>
      : !health.embedModel?.installed
        ? <>Embedding model <b>{health.embedModel.name}</b> is not installed. Run <code>ollama pull {health.embedModel.name}</code>.</>
        : null);

  return (
    <div className={`shell ${open ? 'sidebar-open' : ''}`}>
      <aside className="sidebar" aria-label="Sidebar">
        <div className="sidebar-top">
          <div className="brand"><Logo size={26} /><span>Lumen</span></div>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close sidebar"><PanelLeftClose size={18} /></button>
        </div>

        <button className="btn btn-primary btn-block new-chat" onClick={() => nav('/')}>
          <Plus size={16} /> {t('newChat')}
        </button>

        <div className="search">
          <Search size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchChats')} aria-label={t('searchChats')} />
        </div>

        <nav className="conv-list">
          {!filtered.length && <p className="empty-small">{t('noChats')}</p>}
          {[['pinned', groups.pinned], ['today', groups.today], ['earlier', groups.earlier]].map(([k, list]) =>
            list.length ? (
              <div key={k} className="conv-group">
                <div className="conv-group-label">{t(k)}</div>
                {list.map((c) => <ConvItem key={c.id} c={c} reload={reload} toast={toast} />)}
              </div>
            ) : null
          )}
        </nav>

        <div className="sidebar-nav">
          <NavLink to="/" end className="nav-item"><MessageSquare size={17} /> {t('chats')}</NavLink>
          {user.role === 'admin' && <NavLink to="/knowledge" className="nav-item"><Database size={17} /> {t('knowledge')}</NavLink>}
          {user.role === 'admin' && <NavLink to="/settings" className="nav-item"><Settings size={17} /> {t('settings')}</NavLink>}
        </div>

        <div className="user-card">
          <NavLink to="/account" className="user-link">
            <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
            <div className="user-meta">
              <strong>{user.name}</strong>
              <span>{user.role === 'admin' ? 'Administrator' : 'Member'}</span>
            </div>
          </NavLink>
          <button className="icon-btn" onClick={() => setTheme(nextTheme)} title={`Theme: ${theme}`} aria-label="Toggle theme"><ThemeIcon size={17} /></button>
          <button className="icon-btn" onClick={logout} title={t('signOut')} aria-label={t('signOut')}><LogOut size={17} /></button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />

      <main className="main">
        {!open && (
          <button className="icon-btn sidebar-toggle" onClick={() => setOpen(true)} aria-label="Open sidebar"><PanelLeft size={18} /></button>
        )}
        {problem && (
          <div className="banner"><AlertTriangle size={16} /><span>{problem}</span></div>
        )}
        <Outlet context={{ reloadConversations: reload, conversations, health }} />
      </main>
    </div>
  );
}

function ConvItem({ c, reload, toast }) {
  const nav = useNavigate();
  const { id } = useParams();
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(c.title);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  const save = async () => {
    setEditing(false);
    if (title.trim() && title !== c.title) {
      await api(`/conversations/${c.id}`, { method: 'PATCH', body: { title } });
      reload();
    }
  };
  const remove = async () => {
    await api(`/conversations/${c.id}`, { method: 'DELETE' });
    toast('Conversation deleted', 'success');
    if (id === c.id) nav('/');
    reload();
  };
  const pin = async () => {
    await api(`/conversations/${c.id}`, { method: 'PATCH', body: { pinned: !c.pinned } });
    reload();
  };

  if (editing) {
    return (
      <div className="conv-item editing">
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }} />
        <button className="icon-btn" onClick={save} aria-label="Save"><Check size={14} /></button>
        <button className="icon-btn" onClick={() => setEditing(false)} aria-label="Cancel"><X size={14} /></button>
      </div>
    );
  }

  return (
    <div className={`conv-item ${id === c.id ? 'active' : ''}`}>
      <NavLink to={`/c/${c.id}`} className="conv-link" title={c.title}>{c.title}</NavLink>
      <button className="icon-btn conv-more" onClick={(e) => { e.stopPropagation(); setMenu(!menu); }} aria-label="Conversation options">
        <MoreHorizontal size={15} />
      </button>
      {menu && (
        <div className="menu" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setMenu(false); pin(); }}>{c.pinned ? <PinOff size={14} /> : <Pin size={14} />}{c.pinned ? 'Unpin' : 'Pin'}</button>
          <button onClick={() => { setMenu(false); setEditing(true); }}><Pencil size={14} />Rename</button>
          <button className="danger" onClick={() => { setMenu(false); remove(); }}><Trash2 size={14} />Delete</button>
        </div>
      )}
    </div>
  );
}

export function PageHeader({ icon: Icon, title, subtitle, actions }) {
  return (
    <header className="page-header">
      <div>
        <h1>{Icon && <Icon size={22} />} {title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

