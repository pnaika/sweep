import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { formatBytes, formatDate, previewType } from '../util.js';

function FilePreview({ file }) {
  const type = previewType(file.name);
  const url = api.previewUrl(file.path);

  if (type === 'image') return <img src={url} alt={file.name} />;
  if (type === 'pdf') return <iframe src={url} title={file.name} />;
  if (type === 'video') return <video src={url} controls />;
  if (type === 'audio') return <audio src={url} controls />;
  if (type === 'text') return <TextPreview url={url} />;

  return (
    <div className="preview-empty">
      No preview available for this file type.
      <br /><br />
      Files are confirmed identical by MD5 hash, so they are byte-for-byte the same.
    </div>
  );
}

function TextPreview({ url }) {
  const [text, setText] = useState('Loading...');
  useEffect(() => {
    fetch(url)
      .then((r) => r.text())
      .then((t) => setText(t.slice(0, 50000)))
      .catch((e) => setText(`Error: ${e.message}`));
  }, [url]);
  return <pre>{text}</pre>;
}

function FileMeta({ file, meta }) {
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

export function PreviewModal({ files, onClose }) {
  const ref = useRef(null);
  const [metas, setMetas] = useState({});
  const shown = files.slice(0, 2);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleCancel = (e) => {
      e.preventDefault();
      onClose();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [onClose]);

  useEffect(() => {
    files.forEach((f) => {
      api.previewMeta(f.path)
        .then((m) => setMetas((prev) => ({ ...prev, [f.path]: m })))
        .catch(() => {});
    });
  }, [files]);

  const handleBackdropClick = (e) => {
    if (e.target === ref.current) onClose();
  };

  return (
    <dialog ref={ref} className="modal" onClick={handleBackdropClick}>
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
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <div className={`modal-body${shown.length === 1 ? ' single' : ''}`}>
        {shown.map((f) => (
          <div className="preview-pane" key={f.path}>
            <div className="preview-pane-header">{f.path}</div>
            <div className="preview-content">
              <FilePreview file={f} />
            </div>
            <FileMeta file={f} meta={metas[f.path]} />
          </div>
        ))}
      </div>
    </dialog>
  );
}
