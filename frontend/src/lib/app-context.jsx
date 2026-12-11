import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { api, setToken, getToken } from './api.js';

const Ctx = createContext(null);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [theme, setThemeState] = useState(() => localStorage.getItem('lumen_theme') || 'system');
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const toast = useCallback((message, type = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const setTheme = (t) => {
    localStorage.setItem('lumen_theme', t);
    setThemeState(t);
  };

  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    if (!getToken()) return setBooting(false);
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const h = () => { logout(); toast('Your session expired. Please sign in again.', 'error'); };
    window.addEventListener('lumen:unauthorized', h);
    return () => window.removeEventListener('lumen:unauthorized', h);
  }, [logout, toast]);

  const login = (token, u) => {
    setToken(token);
    setUser(u);
  };

  return (
    <Ctx.Provider value={{ user, setUser, booting, login, logout, theme, setTheme, toast, toasts }}>
      {children}
    </Ctx.Provider>
  );
}

export const useApp = () => useContext(Ctx);
