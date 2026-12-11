import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useApp } from '../lib/app-context.jsx';

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info };

export default function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => {
        const I = ICON[t.type] || Info;
        return (
          <div key={t.id} className={`toast toast-${t.type}`}>
            <I size={16} />
            <span>{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}
