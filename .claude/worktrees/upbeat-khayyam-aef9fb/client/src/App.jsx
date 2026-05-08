import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useScan } from './hooks/useScan.js';
import { useToast } from './hooks/useToast.js';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { PickerView } from './components/PickerView.jsx';
import { ScanningView } from './components/ScanningView.jsx';
import { ResultsView } from './components/ResultsView.jsx';
import { PreviewModal } from './components/PreviewModal.jsx';
import { GmailView } from './components/GmailView.jsx';
import { Toast } from './components/ui/Toast.jsx';
import { ConfirmDialog } from './components/ui/ConfirmDialog.jsx';

const TABS = [
  { id: 'files', label: 'Files' },
  { id: 'gmail', label: 'Gmail' },
];

export default function App() {
  const [home, setHome] = useState('');
  const [tab, setTab] = useState('files');
  const [previewFiles, setPreviewFiles] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(false);
  const { toast, showToast } = useToast();
  const scan = useScan();

  useEffect(() => {
    api.health().then((d) => setHome(d.home)).catch(() => {});
  }, []);

  const handleDeleteRequest = () => {
    if (scan.selected.size === 0) return;
    setPendingDelete(true);
  };

  const handleDeleteConfirm = async () => {
    setPendingDelete(false);
    const paths = Array.from(scan.selected);
    try {
      const data = await api.deleteFiles(paths);
      const successes = data.results.filter((x) => x.ok);
      const failures = data.results.filter((x) => !x.ok);
      scan.removeDeletedFiles(new Set(successes.map((s) => s.path)));
      if (failures.length === 0) {
        showToast(`Moved ${successes.length} file${successes.length === 1 ? '' : 's'} to Trash`);
      } else {
        showToast(`${successes.length} succeeded, ${failures.length} failed`, 'error');
      }
    } catch (err) {
      showToast(`Delete failed: ${err.message}`, 'error');
    }
  };

  const reveal = async (path) => {
    try { await api.reveal(path); } catch { /* fire-and-forget */ }
  };

  return (
    <ErrorBoundary>
      <div className="app">
        <header className="header">
          <div className="logo">
            Sweep<span className="logo-dot">.</span>
          </div>

          <nav className="tab-nav">
            {TABS.map(t => (
              <button
                key={t.id}
                className={`tab-btn ${tab === t.id ? 'active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="tagline">
            {home ? `~ ${home}` : 'local · safe · reversible'}
          </div>
        </header>

        <main className="main">
          {tab === 'files' && (
            <>
              {scan.view === 'picker' && (
                <PickerView
                  folder={scan.folder}
                  setFolder={scan.setFolder}
                  exclusions={scan.exclusions}
                  setExclusions={scan.setExclusions}
                  onSubmit={scan.startScan}
                  error={scan.error}
                />
              )}
              {scan.view === 'scanning' && scan.scanState && (
                <ScanningView state={scan.scanState} />
              )}
              {scan.view === 'results' && scan.scanState && (
                <ResultsView
                  state={scan.scanState}
                  selected={scan.selected}
                  excludedFolders={scan.excludedFolders}
                  onToggle={scan.toggleSelect}
                  onToggleExcludeFolder={scan.toggleExcludeFolder}
                  onSelectAllExceptKeeper={scan.selectAllExceptKeeper}
                  onClearSet={scan.clearSetSelection}
                  onDelete={handleDeleteRequest}
                  onReveal={reveal}
                  onPreview={setPreviewFiles}
                  onReset={scan.reset}
                />
              )}
            </>
          )}

          {tab === 'gmail' && <GmailView />}
        </main>

        {previewFiles && (
          <PreviewModal files={previewFiles} onClose={() => setPreviewFiles(null)} />
        )}

        <ConfirmDialog
          isOpen={pendingDelete}
          message={`Move ${scan.selected.size} file${scan.selected.size === 1 ? '' : 's'} to Trash? Files can be recovered from the Trash until you empty it.`}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setPendingDelete(false)}
        />

        <Toast toast={toast} />
      </div>
    </ErrorBoundary>
  );
}
