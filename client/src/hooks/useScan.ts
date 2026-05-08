import { useState, useCallback, useRef, useEffect, type FormEvent } from 'react';
import { api } from '../lib/api.js';
import { suggestKeeper, isDirExcluded } from '../lib/util.js';
import type { ScanState, DuplicateSet } from '../types/index.js';

export function useScan() {
  const [view, setView] = useState<'picker' | 'scanning' | 'results'>('picker');
  const [folder, setFolder] = useState('~/Downloads');
  const [exclusions, setExclusions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scanState, setScanState] = useState<ScanState | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [excludedFolders, setExcludedFolders] = useState<Set<string>>(new Set());

  const cancelRef = useRef(false);
  const scanStateRef = useRef<ScanState | null>(null);

  useEffect(() => { scanStateRef.current = scanState; }, [scanState]);

  const startScan = useCallback(async (e?: FormEvent) => {
    e?.preventDefault();
    if (!folder.trim()) { setError('Please enter a folder path.'); return; }
    setError(null);
    cancelRef.current = false;

    try {
      const data = await api.startScan(folder, exclusions);
      setView('scanning');

      const poll = async () => {
        if (cancelRef.current) return;
        try {
          const result = await api.getScan(data.scanId);
          if (cancelRef.current) return;
          setScanState(result);
          if (result.status === 'complete') {
            const initialSelected = new Set<string>();
            for (const set of result.duplicateSets) {
              const keeper = suggestKeeper(set.files);
              for (const f of set.files) {
                if (f.path !== keeper.path) initialSelected.add(f.path);
              }
            }
            setSelected(initialSelected);
            setView('results');
          } else if (result.status === 'error') {
            setError(result.error);
            setView('picker');
          } else {
            setTimeout(poll, 400);
          }
        } catch (err) {
          if (!cancelRef.current) {
            setError((err as Error).message);
            setView('picker');
          }
        }
      };

      poll();
    } catch (err) {
      setError((err as Error).message);
    }
  }, [folder, exclusions]);

  const toggleSelect = useCallback((path: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });
  }, []);

  const selectAllExceptKeeper = useCallback((set: DuplicateSet) => {
    const keeper = suggestKeeper(set.files);
    setSelected(prev => {
      const next = new Set(prev);
      set.files.forEach(f => next.delete(f.path));
      set.files.forEach(f => { if (f.path !== keeper.path) next.add(f.path); });
      return next;
    });
  }, []);

  const clearSetSelection = useCallback((set: DuplicateSet) => {
    setSelected(prev => {
      const next = new Set(prev);
      set.files.forEach(f => next.delete(f.path));
      return next;
    });
  }, []);

  const removeDeletedFiles = useCallback((deletedPaths: Set<string>) => {
    setScanState(prev => prev ? ({
      ...prev,
      duplicateSets: prev.duplicateSets
        .map(set => ({ ...set, files: set.files.filter(f => !deletedPaths.has(f.path)) }))
        .filter(set => set.files.length > 1),
    }) : prev);
    setSelected(new Set());
  }, []);

  const toggleExcludeFolder = useCallback((dir: string) => {
    setExcludedFolders(prev => {
      const next = new Set(prev);
      if (isDirExcluded(dir, prev)) {
        for (const excl of prev) {
          if (dir === excl || dir.startsWith(excl + '/') || excl.startsWith(dir + '/')) next.delete(excl);
        }
      } else {
        next.add(dir);
        for (const excl of prev) {
          if (excl.startsWith(dir + '/')) next.delete(excl);
        }
        setSelected(sel => {
          const selNext = new Set(sel);
          const current = scanStateRef.current;
          if (current) {
            for (const set of current.duplicateSets) {
              for (const f of set.files) {
                if (f.dir === dir || f.dir.startsWith(dir + '/')) selNext.delete(f.path);
              }
            }
          }
          return selNext;
        });
      }
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    cancelRef.current = true;
    setView('picker');
    setScanState(null);
    setSelected(new Set());
    setExcludedFolders(new Set());
    setError(null);
    setExclusions([]);
  }, []);

  return {
    view, folder, setFolder, exclusions, setExclusions,
    error, scanState, selected, excludedFolders,
    startScan, toggleSelect, selectAllExceptKeeper,
    clearSetSelection, removeDeletedFiles, toggleExcludeFolder, reset,
  };
}
