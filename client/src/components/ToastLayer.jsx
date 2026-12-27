import { AlertCircle, CheckCircle2, Info } from "lucide-react";

export function ToastLayer({ toasts, onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="toast-layer" aria-live="polite" aria-label="Notifications">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast-item toast-${toast.tone || "info"}`}
          role="status"
          onClick={() => onDismiss(toast.id)}
        >
          {toast.tone === "ok" && <CheckCircle2 size={15} />}
          {toast.tone === "error" && <AlertCircle size={15} />}
          {(!toast.tone || toast.tone === "info") && <Info size={15} />}
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
