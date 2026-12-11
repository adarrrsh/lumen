import { useState } from 'react';
import { UserRound, Save, Loader2, KeyRound, Palette } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app-context.jsx';
import { useI18n, UI_LANGUAGES } from '../lib/i18n.jsx';
import { PageHeader } from '../components/Layout.jsx';

export default function AccountPage() {
  const { user, setUser, toast, theme, setTheme } = useApp();
  const { t, lang, setLang } = useI18n();
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [busy, setBusy] = useState(false);

  const saveProfile = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const d = await api('/auth/me', { method: 'PATCH', body: { name } });
      setUser(d.user);
      toast('Profile updated', 'success');
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  };

  const savePw = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/me', { method: 'PATCH', body: pw });
      setPw({ currentPassword: '', newPassword: '' });
      toast('Password changed', 'success');
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="page narrow">
      <PageHeader icon={UserRound} title={t('account')} subtitle={user.email} />

      <section className="card">
        <h3 className="card-title"><UserRound size={16} /> Profile</h3>
        <form onSubmit={saveProfile} className="stack">
          <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : <Save size={16} />} Save</button>
        </form>
      </section>

      <section className="card">
        <h3 className="card-title"><Palette size={16} /> Appearance &amp; language</h3>
        <div className="seg">
          {['system', 'light', 'dark'].map((x) => (
            <button key={x} className={theme === x ? 'active' : ''} onClick={() => setTheme(x)}>{x[0].toUpperCase() + x.slice(1)}</button>
          ))}
        </div>
        <label className="field">
          <span>Interface language</span>
          <select value={lang} onChange={(e) => setLang(e.target.value)}>
            {UI_LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </label>
        <p className="muted small">The assistant can reply in many more languages. Pick one from the globe menu in the chat box, or leave it on auto-detect.</p>
      </section>

      <section className="card">
        <h3 className="card-title"><KeyRound size={16} /> Change password</h3>
        <form onSubmit={savePw} className="stack">
          <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></label>
          <label className="field"><span>New password</span><input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></label>
          <button className="btn" disabled={!pw.currentPassword || pw.newPassword.length < 8}>Update password</button>
        </form>
      </section>
    </div>
  );
}
