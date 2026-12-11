import { Routes, Route, Navigate } from 'react-router-dom';
import { useApp } from './lib/app-context.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Layout from './components/Layout.jsx';
import ChatPage from './pages/ChatPage.jsx';
import KnowledgePage from './pages/KnowledgePage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import AccountPage from './pages/AccountPage.jsx';
import Toasts from './components/Toasts.jsx';
import Logo from './components/Logo.jsx';

export default function App() {
  const { user, booting } = useApp();

  if (booting) {
    return (
      <div className="boot">
        <Logo size={40} />
      </div>
    );
  }

  return (
    <>
      {!user ? (
        <AuthPage />
      ) : (
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<ChatPage />} />
            <Route path="/c/:id" element={<ChatPage />} />
            <Route path="/account" element={<AccountPage />} />
            {user.role === 'admin' && <Route path="/knowledge" element={<KnowledgePage />} />}
            {user.role === 'admin' && <Route path="/settings" element={<SettingsPage />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}
      <Toasts />
    </>
  );
}
