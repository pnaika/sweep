import type { ScanState, FileMeta, GmailStatus } from '../types/index.js';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, options);
  const data: { error?: string } & Record<string, unknown> = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: ${res.status}`);
  return data as T;
}

function json(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export const api = {
  health: () => request<{ ok: boolean; home: string }>('/api/health'),

  pickFolder: () => request<{ folder?: string; cancelled?: boolean }>('/api/pick-folder', { method: 'POST' }),

  startScan: (folder: string, skipPatterns: string[]) =>
    request<{ scanId: string }>('/api/scan', json({ folder, skipPatterns })),

  getScan: (scanId: string) => request<ScanState>(`/api/scan/${scanId}`),

  deleteFiles: (paths: string[]) =>
    request<{ results: { path: string; ok: boolean; error?: string }[] }>('/api/delete', json({ paths })),

  reveal: (path: string) => request<{ ok: boolean }>('/api/reveal', json({ path })),

  previewUrl: (path: string) => `/api/preview?path=${encodeURIComponent(path)}&t=${Date.now()}`,

  previewMeta: (path: string) => request<FileMeta>(`/api/preview-meta?path=${encodeURIComponent(path)}`),

  gmail: {
    status: () => request<GmailStatus>('/api/gmail/status'),

    setup: (clientId: string, clientSecret: string) =>
      request<{ ok: boolean }>('/api/gmail/setup', json({ clientId, clientSecret })),

    authUrl: () => request<{ url: string }>('/api/gmail/auth-url'),

    disconnect: () => request<{ ok: boolean }>('/api/gmail/disconnect', { method: 'POST' }),

    threads: (pageToken?: string | null, year?: number, month?: number, day?: number, category = 'promotions') => {
      const params = new URLSearchParams();
      if (pageToken) params.set('pageToken', pageToken);
      if (year)     params.set('year',     String(year));
      if (month)    params.set('month',    String(month));
      if (day)      params.set('day',      String(day));
      if (category) params.set('category', category);
      const qs = params.toString();
      return request<{ threads: import('../types/index.js').GmailThread[]; nextPageToken: string | null; total?: number }>(
        `/api/gmail/threads${qs ? `?${qs}` : ''}`
      );
    },

    trash: (threadIds: string[]) =>
      request<{ results: { id: string; ok: boolean }[] }>('/api/gmail/trash', json({ threadIds })),

    archive: (params: {
      fromYear: number; fromMonth?: number; fromDay?: number;
      toYear: number;   toMonth?: number;  toDay?: number;
      labelName: string; category?: string;
    }) => request<{ moved: number; labelId: string | null; labelName: string }>('/api/gmail/archive', json(params)),

    smartFilter: (senders: Array<{ from: string; subject: string; count: number }>, prompt: string) =>
      request<{ matchingIndices: number[] }>('/api/gmail/smart-filter', json({ senders, prompt })),
  },
};
