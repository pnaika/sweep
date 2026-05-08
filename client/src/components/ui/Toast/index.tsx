import type { Toast as ToastType } from '../../../types/index.js';

interface ToastProps {
  toast: ToastType | null;
}

export function Toast({ toast }: ToastProps) {
  if (!toast) return null;
  return (
    <div className={`toast toast--${toast.kind}`} role="status" aria-live="polite">
      {toast.message}
    </div>
  );
}
