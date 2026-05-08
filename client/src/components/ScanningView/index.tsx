import './ScanningView.css';
import type { ScanState } from '../../types/index.js';

interface ScanningViewProps { state: ScanState; }

export function ScanningView({ state }: ScanningViewProps) {
  return (
    <div className="scanning">
      <h2>Scanning…</h2>
      <div className="scan-folder">{state.folder}</div>

      <div className="progress-grid">
        <div className="progress-cell">
          <div className="progress-label">Files Found</div>
          <div className={`progress-value${state.phase === 'enumerating' ? ' active' : ''}`}>
            {state.filesFound.toLocaleString()}
          </div>
        </div>
        <div className="progress-cell">
          <div className="progress-label">Hash Candidates</div>
          <div className="progress-value">{state.candidates.toLocaleString()}</div>
        </div>
        <div className="progress-cell">
          <div className="progress-label">Hashed</div>
          <div className={`progress-value${state.phase === 'hashing' ? ' active' : ''}`}>
            {state.filesHashed.toLocaleString()}
            {state.candidates > 0 && (
              <span className="progress-value-sub">/ {state.candidates.toLocaleString()}</span>
            )}
          </div>
        </div>
      </div>

      <div className="scan-phase">
        <div className="spinner" aria-hidden="true" />
        <span>
          {state.phase === 'enumerating' && 'Walking directory tree…'}
          {state.phase === 'hashing' && 'Computing content hashes…'}
        </span>
      </div>
    </div>
  );
}
