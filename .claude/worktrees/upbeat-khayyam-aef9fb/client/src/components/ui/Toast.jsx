export function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div
      className={`toast toast--${toast.kind}`}
      role="status"
      aria-live="polite"
    >
      {toast.message}
    </div>
  );
}
