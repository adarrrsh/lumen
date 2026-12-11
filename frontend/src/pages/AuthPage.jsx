import { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldCheck, Globe2, FileSearch, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app-context.jsx';
import Logo from '../components/Logo.jsx';

export default function AuthPage() {
  const { login } = useApp();
  const [mode, setMode] = useState('login');
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/auth/status').then((s) => {
      setStatus(s);
      if (!s.hasUsers) setMode('register');
    }).catch((e) => setError(e.message));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = mode === 'login' ? { email: form.email, password: form.password } : form;
      const d = await api(`/auth/${mode}`, { method: 'POST', body });
      login(d.token, d.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const firstRun = status && !status.hasUsers;
  const canRegister = firstRun || status?.allowRegistration;

  return (
    <div className="auth">
      <aside className="auth-hero">
        <div className="auth-brand"><Logo size={36} /><span>Lumen</span></div>
        <h1>Your private knowledge assistant.</h1>
        <p>Runs entirely on your own machine with lightweight open models. Your documents never leave your device.</p>
        <ul className="auth-features">
          <li><FileSearch size={18} /> Answers grounded in your files &amp; websites, with citations</li>
          <li><RefreshCw size={18} /> Knowledge base that refreshes itself on a schedule</li>
          <li><Globe2 size={18} /> Understands and replies in 20+ languages</li>
          <li><ShieldCheck size={18} /> Built-in guardrails, PII redaction &amp; access control</li>
        </ul>
      </aside>

      <main className="auth-panel">
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="auth-brand mobile-only"><Logo size={30} /><span>Lumen</span></div>
          <h2>{firstRun ? 'Create the admin account' : mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="muted">
            {firstRun ? 'The first account manages the knowledge base and settings.' : mode === 'login' ? 'Sign in to continue to your assistant.' : 'It only takes a few seconds.'}
          </p>

          {mode === 'register' && (
            <label className="field">
              <span>Full name</span>
              <input autoFocus value={form.name} onChange={set('name')} placeholder="Ada Lovelace" autoComplete="name" />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input type="email" autoFocus={mode === 'login'} value={form.email} onChange={set('email')} placeholder="you@company.com" autoComplete="email" />
          </label>
          <label className="field">
            <span>Password</span>
            <div className="input-icon">
              <input type={show ? 'text' : 'password'} value={form.password} onChange={set('password')} placeholder={mode === 'register' ? 'At least 8 characters, with a number' : '••••••••'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          {error && <div className="alert alert-error">{error}</div>}

          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy && <Loader2 size={16} className="spin" />}
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </button>

          {!firstRun && (
            <p className="auth-switch">
              {mode === 'login' ? (
                canRegister ? <>New here? <button type="button" className="link" onClick={() => { setMode('register'); setError(''); }}>Create an account</button></> : 'Ask your administrator for an account.'
              ) : (
                <>Already have an account? <button type="button" className="link" onClick={() => { setMode('login'); setError(''); }}>Sign in</button></>
              )}
            </p>
          )}
        </form>
      </main>
    </div>
  );
}
