async function request(path, options = {}) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed: ${res.status}`);
  return data;
}

export const api = {
  health: () => request('/api/health'),

  pickFolder: () => request('/api/pick-folder', { method: 'POST' }),

  startScan: (folder, skipPatterns) =>
    request('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder, skipPatterns }),
    }),

  getScan: (scanId) => request(`/api/scan/${scanId}`),

  deleteFiles: (paths) =>
    request('/api/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    }),

  reveal: (path) =>
    request('/api/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    }),

  previewUrl: (path) => `/api/preview?path=${encodeURIComponent(path)}&t=${Date.now()}`,

  previewMeta: (path) => request(`/api/preview-meta?path=${encodeURIComponent(path)}`),
};
