import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast-card ${t.type}`}>
          <div style={{ marginTop: 1, flexShrink: 0 }}>
            {t.type === 'success' && <CheckCircle2 size={16} color="#10b981" />}
            {t.type === 'error' && <AlertCircle size={16} color="#ef4444" />}
            {t.type === 'warning' && <AlertCircle size={16} color="#f59e0b" />}
            {t.type === 'info' && <Info size={16} color="#f97316" />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{t.title}</div>
            {t.detail && (
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                {t.detail}
              </div>
            )}
          </div>
          <button
            className="btn btn-ghost btn-icon"
            style={{ width: 22, height: 22 }}
            onClick={() => onDismiss(t.id)}
            aria-label="Cerrar notificación"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
};
