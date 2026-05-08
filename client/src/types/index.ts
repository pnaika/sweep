// ── File scanner ──────────────────────────────────────────────────────────────

export interface FileEntry {
  path: string;
  name: string;
  dir: string;
}

export interface DuplicateSet {
  hash: string;
  size: number;
  files: FileEntry[];
}

export interface ScanState {
  id: string;
  folder: string;
  status: 'scanning' | 'complete' | 'error';
  phase: 'enumerating' | 'hashing';
  filesFound: number;
  filesHashed: number;
  candidates: number;
  duplicateSets: DuplicateSet[];
  error: string | null;
  startedAt: number;
  finishedAt?: number;
}

export interface FileMeta {
  path: string;
  name: string;
  size: number;
  modified: string;
  created: string;
  ext: string;
}

// ── Gmail ─────────────────────────────────────────────────────────────────────

export interface GmailThread {
  id: string;
  from: string;
  subject: string;
  snippet: string;
  date: string | null;
}

export interface SenderGroup {
  from: string;
  subject: string;
  threads: GmailThread[];
}

export interface GmailUser {
  email: string;
  name: string;
  picture?: string;
}

export interface GmailStatus {
  configured: boolean;
  connected: boolean;
  user: GmailUser | null;
}

// ── UI ────────────────────────────────────────────────────────────────────────

export interface Toast {
  message: string;
  kind: 'success' | 'error' | 'info';
}

export type ToastKind = Toast['kind'];
