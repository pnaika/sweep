import { useEffect, useRef, useState } from 'react';
import './PreviewModal.css';
import { api } from '../../lib/api.js';
import { formatBytes, formatDate, previewType } from '../../lib/util.js';
import type { FileEntry, FileMeta } from '../../types/index.js';

function FilePreview({ file }: { file: FileEntry }) {
  const type = previewType(file.name);
  const url = api.previewUrl(file.path);
  if (type === 'image') return <img src={url} alt={file.name} />;
  if (type === 'pdf') return <iframe src={url} title={file.name} />;
  if (type === 'video') return <video src={url} controls />;
  if (type === 'audio') return <audio src={url} controls />;
  if (type === 'text') return <TextPreview url={url} />;
  return (
    <div className="preview-empty">
      No preview available for this file type.<br /><br />
      Files are confirmed identical by MD5 hash, so they are byte-for-byte the same.
    </div>
  );
}

function TextPreview({ url }: { url: string }) {
  const [text, setText] = useState('Loading...');
  useEffect(() => {
    fetch(url)
      .then(r => r.text())
      .then(t => setText(t.slice(0, 50000)))
      .catch(e => setText(`Error: ${(e as Error).message}`));
  }, [url]);
  return <pre>{text}</pre>;
}

function FileMetaPanel({ file, meta }: { file: FileEntry; meta?: FileMeta }) {
  if (!meta) return null;
  return (
    <dl className="preview-meta">
      <dt>Size</dt><dd>{formatBytes(meta.size)} · {meta.size.toLocaleString()} bytes</dd>
      <dt>Modified</dt><dd>{formatDate(meta.modified)}</dd>
      <dt>Created</dt><dd>{formatDate(meta.created)}</dd>
      <dt>Path</dt><dd>{file.path}</dd>
    </dl>
  );
}

interface PreviewModalProps {
  files: FileEntry[];
  onClose: () => void;
}

export function PreviewModal({ files, onClose }: PreviewModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [metas, setMetas] = useState<Record<string, FileMeta>>({});
  const shown = files.slice(0, 2);

  useEffect(() => { ref.current?.showModal(); }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleCancel = (e: Event) => { e.preventDefault(); onClose(); };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [onClose]);

  useEffect(() => {
    files.forEach(f => {
      api.previewMeta(f.path)
        .then(m => setMetas(prev => ({ ...prev, [f.path]: m })))
        .catch(() => {});
    });
  }, [files]);

  return (
    <dialog ref={ref} className="modal" onClick={e => { if (e.target === ref.current) onClose(); }}>
      <div className="modal-header">
        <div>
          <div className="modal-title">Side-by-side comparison</div>
          <div className="modal-badge-row">
            <span className="match-badge">
              <span className="match-badge-dot" aria-hidden="true" />
              Identical content (MD5 verified)
            </span>
          </div>
        </div>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className={`modal-body${shown.length === 1 ? ' single' : ''}`}>
        {shown.map(f => (
          <div className="preview-pane" key={f.path}>
            <div className="preview-pane-header">{f.path}</div>
            <div className="preview-content"><FilePreview file={f} /></div>
            <FileMetaPanel file={f} meta={metas[f.path]} />
          </div>
        ))}
      </div>
    </dialog>
  );
}
