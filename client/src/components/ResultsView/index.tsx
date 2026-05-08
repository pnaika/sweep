import { useMemo } from 'react';
import './ResultsView.css';
import { formatBytes } from '../../lib/util.js';
import { FolderTree } from '../FolderTree/index.js';
import { DuplicateSet } from '../DuplicateSet/index.js';
import type { ScanState, DuplicateSet as DuplicateSetType, FileEntry } from '../../types/index.js';

interface ResultsViewProps {
  state: ScanState;
  selected: Set<string>;
  excludedFolders: Set<string>;
  onToggle: (path: string) => void;
  onToggleExcludeFolder: (dir: string) => void;
  onSelectAllExceptKeeper: (set: DuplicateSetType) => void;
  onClearSet: (set: DuplicateSetType) => void;
  onDelete: () => void;
  onReveal: (path: string) => void;
  onPreview: (files: FileEntry[]) => void;
  onReset: () => void;
}

export function ResultsView({ state, selected, excludedFolders, onToggle, onToggleExcludeFolder, onSelectAllExceptKeeper, onClearSet, onDelete, onReveal, onPreview, onReset }: ResultsViewProps) {
  const { allFolders, commonRoot, totalDupes, totalWaste, selectedSize } = useMemo(() => {
    const folderMap = new Map<string, number>();
    let dupes = 0, waste = 0, selSize = 0;

    for (const set of state.duplicateSets) {
      dupes += set.files.length - 1;
      waste += set.size * (set.files.length - 1);
      selSize += set.files.filter(f => selected.has(f.path)).length * set.size;
      for (const f of set.files) folderMap.set(f.dir, (folderMap.get(f.dir) ?? 0) + 1);
    }

    const folders = [...folderMap.entries()].map(([dir, count]) => ({ dir, count }));
    let root = folders[0]?.dir ?? '';
    for (const { dir } of folders) {
      while (root && !dir.startsWith(root)) root = root.slice(0, root.lastIndexOf('/'));
    }

    return { allFolders: folders, commonRoot: root, totalDupes: dupes, totalWaste: waste, selectedSize: selSize };
  }, [state.duplicateSets, selected]);

  if (state.duplicateSets.length === 0) {
    return (
      <div className="empty">
        <h2>All clean.</h2>
        <p>No duplicate files found in this folder.</p>
        <button type="button" className="btn btn-ghost empty-action" onClick={onReset}>Scan another folder</button>
      </div>
    );
  }

  return (
    <>
      <div className="results-header">
        <div>
          <div className="results-title">Found <em>{state.duplicateSets.length}</em> duplicate sets</div>
          <div className="results-meta">
            {totalDupes} redundant files · {formatBytes(totalWaste)} reclaimable · scanned {state.filesFound.toLocaleString()} files
          </div>
        </div>
        <div className="results-actions">
          <button type="button" className="btn btn-ghost" onClick={onReset}>New scan</button>
          <button type="button" className="btn btn-danger" onClick={onDelete} disabled={selected.size === 0}>
            Trash {selected.size > 0 && `(${selected.size}) — ${formatBytes(selectedSize)}`}
          </button>
        </div>
      </div>

      <FolderTree allFolders={allFolders} rootPath={commonRoot} excludedFolders={excludedFolders} onToggle={onToggleExcludeFolder} />

      <div className="sets">
        {state.duplicateSets.map(set => (
          <DuplicateSet
            key={set.hash}
            set={set}
            selected={selected}
            excludedFolders={excludedFolders}
            onToggle={onToggle}
            onSelectAllExceptKeeper={onSelectAllExceptKeeper}
            onClearSet={onClearSet}
            onReveal={onReveal}
            onPreview={onPreview}
          />
        ))}
      </div>
    </>
  );
}
