import { useState } from 'react';
import './PickerView.css';
import { api } from '../../lib/api.js';

const SUGGESTIONS = ['~/Downloads', '~/Desktop', '~/Documents', '~/Pictures'];
const DEFAULT_EXCLUSIONS = ['node_modules', '.git', 'Visual Studio Code.app', 'Xcode.app'];

interface PickerViewProps {
  folder: string;
  setFolder: (f: string) => void;
  exclusions: string[];
  setExclusions: (fn: (prev: string[]) => string[]) => void;
  onSubmit: (e: React.FormEvent) => void;
  error: string | null;
}

export function PickerView({ folder, setFolder, exclusions, setExclusions, onSubmit, error }: PickerViewProps) {
  const [excludeInput, setExcludeInput] = useState('');
  const [browsing, setBrowsing] = useState(false);

  const browseFolder = async () => {
    setBrowsing(true);
    try {
      const data = await api.pickFolder();
      if (data.folder) setFolder(data.folder);
    } finally {
      setBrowsing(false);
    }
  };

  const addExclusion = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || exclusions.includes(trimmed)) return;
    setExclusions(prev => [...prev, trimmed]);
    setExcludeInput('');
  };

  const removeExclusion = (pattern: string) =>
    setExclusions(prev => prev.filter(p => p !== pattern));

  const togglePreset = (preset: string) => {
    if (exclusions.includes(preset)) removeExclusion(preset);
    else setExclusions(prev => [...prev, preset]);
  };

  return (
    <div className="picker">
      <h1>Find what&apos;s <em>actually</em> taking up space.</h1>
      <p>
        Point Sweep at a folder. It hashes every file, finds true duplicates by content (not just
        filename), and lets you preview and remove them — safely, into Trash.
      </p>

      <form className="picker-form" onSubmit={onSubmit}>
        <input
          className="picker-input"
          value={folder}
          onChange={e => setFolder(e.target.value)}
          placeholder="/Users/you/Downloads"
          autoFocus
          spellCheck={false}
        />
        <button
          className="picker-btn-browse"
          type="button"
          onClick={browseFolder}
          disabled={browsing}
          title="Choose a folder using Finder"
        >
          {browsing ? '…' : 'Browse'}
        </button>
        <button className="picker-btn" type="submit">Scan</button>
      </form>

      <div className="suggestions">
        <span className="suggestions-label">Quick:</span>
        {SUGGESTIONS.map(s => (
          <button key={s} className="suggestion-chip" type="button" onClick={() => setFolder(s)}>{s}</button>
        ))}
      </div>

      <div className="exclusions">
        <div className="exclusions-header">
          <span className="exclusions-label">Exclude folders / patterns</span>
          <span className="exclusions-hint">Files inside matching paths are skipped entirely</span>
        </div>
        <div className="exclusions-presets">
          {DEFAULT_EXCLUSIONS.map(preset => (
            <button
              key={preset}
              type="button"
              className={`exclusion-preset${exclusions.includes(preset) ? ' active' : ''}`}
              onClick={() => togglePreset(preset)}
            >
              {exclusions.includes(preset) ? '✕ ' : '+ '}{preset}
            </button>
          ))}
        </div>
        <div className="exclusion-input-row">
          <input
            className="exclusion-input"
            value={excludeInput}
            onChange={e => setExcludeInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addExclusion(excludeInput); } }}
            placeholder="Custom pattern, e.g. .Trash or Parallels"
            spellCheck={false}
          />
          <button
            type="button"
            className="exclusion-add-btn"
            onClick={() => addExclusion(excludeInput)}
            disabled={!excludeInput.trim()}
          >
            Add
          </button>
        </div>
        {exclusions.length > 0 && (
          <div className="exclusion-tags">
            {exclusions.map(p => (
              <span key={p} className="exclusion-tag">
                {p}
                <button type="button" onClick={() => removeExclusion(p)} aria-label={`Remove ${p}`}>×</button>
              </span>
            ))}
          </div>
        )}
      </div>

      {error && <div className="error-banner" role="alert">{error}</div>}
    </div>
  );
}
