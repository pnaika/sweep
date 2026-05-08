import { useState, useCallback, useRef, useEffect } from 'react';
import { api } from '../api.js';
import { suggestKeeper, isDirExcluded } from '../util.js';

export function useScan() {
  const [view, setView] = useState('picker'); // picker | scanning | results
  const [folder, setFolder] = useState('~/Downloads');
  const [exclusions, setExclusions] = useState([]);
  const [error, setError] = useState(null);
  const [scanState, setScanState] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [excludedFolders, setExcludedFolders] = useState(new Set());

  const cancelRef = useRef(false);
  const scanStateRef = useRef(null);

  useEffect(() => {
    scanStateRef.current = scanState;
  }, [scanState]);

  const startScan = useCallback(async (e) => {
    e?.preventDefault();
    if (!folder.trim()) {
      setError('Please enter a folder path.');
      return;
    }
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
            const initialSelected = new Set();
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
            setError(err.message);
            setView('picker');
          }
        }
      };

      poll();
    } catch (err) {
      setError(err.message);
    }
  }, [folder, exclusions]);

  const toggleSelect = useCallback((path) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });
  }, []);

  const selectAllExceptKeeper = useCallback((set) => {
    const keeper = suggestKeeper(set.files);
    setSelected((prev) => {
      const next = new Set(prev);
      set.files.forEach((f) => next.delete(f.path));
      set.files.forEach((f) => { if (f.path !== keeper.path) next.add(f.path); });
      return next;
    });
  }, []);

  const clearSetSelection = useCallback((set) => {
    setSelected((prev) => {
      const next = new Set(prev);
      set.files.forEach((f) => next.delete(f.path));
      return next;
    });
  }, []);

  const removeDeletedFiles = useCallback((deletedPaths) => {
    setScanState((prev) => ({
      ...prev,
      duplicateSets: prev.duplicateSets
        .map((set) => ({ ...set, files: set.files.filter((f) => !deletedPaths.has(f.path)) }))
        .filter((set) => set.files.length > 1),
    }));
    setSelected(new Set());
  }, []);

  const toggleExcludeFolder = useCallback((dir) => {
    setExcludedFolders((prev) => {
      const next = new Set(prev);
      if (isDirExcluded(dir, prev)) {
        for (const excl of prev) {
          if (dir === excl || dir.startsWith(excl + '/') || excl.startsWith(dir + '/')) {
            next.delete(excl);
          }
        }
      } else {
        next.add(dir);
        for (const excl of prev) {
          if (excl.startsWith(dir + '/')) next.delete(excl);
        }
        setSelected((sel) => {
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
    view,
    folder, setFolder,
    exclusions, setExclusions,
    error,
    scanState,
    selected,
    excludedFolders,
    startScan,
    toggleSelect,
    selectAllExceptKeeper,
    clearSetSelection,
    removeDeletedFiles,
    toggleExcludeFolder,
    reset,
  };
}
