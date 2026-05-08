import { formatBytes, isDirExcluded, suggestKeeper } from '../util.js';
import { Checkbox } from './ui/Checkbox.jsx';
import { IconButton } from './ui/IconButton.jsx';

export function DuplicateSet({
  set,
  selected,
  excludedFolders,
  onToggle,
  onSelectAllExceptKeeper,
  onClearSet,
  onReveal,
  onPreview,
}) {
  const keeper = suggestKeeper(set.files);
  const waste = set.size * (set.files.length - 1);

  return (
    <div className="set">
      <div className="set-header">
        <div className="set-info">
          <span className="set-count">{set.files.length} copies</span>
          <span className="set-size">{formatBytes(set.size)} each</span>
          <span className="set-waste">· {formatBytes(waste)} reclaimable</span>
        </div>
        <div className="set-quick">
          <button type="button" className="quick-btn" onClick={() => onPreview(set.files)}>
            Compare
          </button>
          <button type="button" className="quick-btn" onClick={() => onSelectAllExceptKeeper(set)}>
            Select all but suggested
          </button>
          <button type="button" className="quick-btn" onClick={() => onClearSet(set)}>
            Deselect all
          </button>
        </div>
      </div>

      {set.files.map((file) => {
        const isFolderExcluded = isDirExcluded(file.dir, excludedFolders);
        const isSelected = selected.has(file.path) && !isFolderExcluded;
        const isKeeper = file.path === keeper.path && !isSelected;

        return (
          <div
            key={file.path}
            className={[
              'file-row',
              isSelected ? 'selected' : '',
              isKeeper ? 'kept' : '',
              isFolderExcluded ? 'folder-excluded' : '',
            ].filter(Boolean).join(' ')}
          >
            <Checkbox
              checked={isSelected}
              disabled={isFolderExcluded}
              onChange={() => !isFolderExcluded && onToggle(file.path)}
              label={`Select ${file.name}`}
            />
            <div className="file-path">
              <div className="file-name">{file.name}</div>
              <div className="file-dir">{file.dir}</div>
            </div>
            {isFolderExcluded
              ? <span className="file-tag protected">Protected</span>
              : isKeeper
                ? <span className="file-tag keep">Suggested keep</span>
                : <span />
            }
            <div className="file-actions">
              <IconButton
                onClick={() => onPreview([file, ...set.files.filter((f) => f.path !== file.path).slice(0, 1)])}
                title="Preview"
              >
                ◐
              </IconButton>
              <IconButton onClick={() => onReveal(file.path)} title="Reveal in Finder">
                ↗
              </IconButton>
            </div>
          </div>
        );
      })}
    </div>
  );
}
