import { useState, useMemo } from 'react';
import './FolderTree.css';
import { isDirExcluded } from '../../lib/util.js';

interface DirCount { dir: string; count: number; }

interface TreeNodeData {
  path: string;
  name: string;
  fileCount: number;
  children: TreeNodeData[];
}

function buildDirTree(dirCounts: DirCount[], rootPath: string): TreeNodeData {
  const nodes = new Map<string, TreeNodeData>();

  const getNode = (path: string): TreeNodeData => {
    if (!nodes.has(path)) {
      nodes.set(path, {
        path,
        name: path === rootPath ? path : path.slice(path.lastIndexOf('/') + 1),
        fileCount: 0,
        children: [],
      });
    }
    return nodes.get(path)!;
  };

  getNode(rootPath);

  for (const { dir, count } of dirCounts) {
    if (!dir.startsWith(rootPath)) continue;
    getNode(dir).fileCount = count;
    let p = dir;
    while (p !== rootPath) {
      const parent = p.slice(0, p.lastIndexOf('/')) || rootPath;
      const parentNode = getNode(parent);
      const pNode = getNode(p);
      if (!parentNode.children.find(c => c.path === p)) parentNode.children.push(pNode);
      if (parent === rootPath || !parent.startsWith(rootPath)) break;
      p = parent;
    }
  }

  const sortNode = (node: TreeNodeData) => {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    node.children.forEach(sortNode);
  };
  sortNode(getNode(rootPath));
  return getNode(rootPath);
}

interface TreeNodeProps {
  node: TreeNodeData;
  depth: number;
  excludedFolders: Set<string>;
  onToggle: (path: string) => void;
  defaultOpen?: boolean;
}

function TreeNode({ node, depth, excludedFolders, onToggle, defaultOpen }: TreeNodeProps) {
  const [open, setOpen] = useState(defaultOpen ?? depth < 2);
  const hasChildren = node.children.length > 0;
  const isExcluded = isDirExcluded(node.path, excludedFolders);
  const isDirectlyExcluded = excludedFolders.has(node.path);

  return (
    <div className="tree-node">
      <div className={`tree-row depth-${Math.min(depth, 6)}${isExcluded ? ' excluded' : ''}`}>
        <button
          type="button"
          className="tree-expand"
          onClick={() => setOpen(o => !o)}
          style={{ visibility: hasChildren ? 'visible' : 'hidden' }}
          aria-label={open ? 'Collapse' : 'Expand'}
          aria-expanded={open}
        >
          {open ? '▾' : '▸'}
        </button>
        <button
          type="button"
          className={`tree-toggle${isExcluded ? ' is-excluded' : ''}`}
          onClick={() => onToggle(node.path)}
          title={node.path}
          aria-pressed={isExcluded}
        >
          <span className="tree-toggle-icon" aria-hidden="true">{isExcluded ? '⊘' : '⊕'}</span>
          <span className="tree-name">{node.name}</span>
          {node.fileCount > 0 && <span className="tree-count">{node.fileCount}</span>}
          {isDirectlyExcluded && <span className="tree-badge">excluded</span>}
          {isExcluded && !isDirectlyExcluded && <span className="tree-badge inherited">inherited</span>}
        </button>
      </div>
      {hasChildren && open && (
        <div className="tree-children">
          {node.children.map(child => (
            <TreeNode key={child.path} node={child} depth={depth + 1} excludedFolders={excludedFolders} onToggle={onToggle} />
          ))}
        </div>
      )}
    </div>
  );
}

interface FolderTreeProps {
  allFolders: DirCount[];
  rootPath: string;
  excludedFolders: Set<string>;
  onToggle: (path: string) => void;
}

export function FolderTree({ allFolders, rootPath, excludedFolders, onToggle }: FolderTreeProps) {
  const tree = useMemo(() => buildDirTree(allFolders, rootPath), [allFolders, rootPath]);
  const excludedCount = excludedFolders.size;

  return (
    <div className="folder-filter">
      <div className="folder-filter-header">
        <span className="folder-filter-label">Exclude folders from deletion</span>
        <span className="folder-filter-hint">Click a folder to protect it — files inside won&apos;t be trashed</span>
      </div>
      <div className="folder-tree">
        <TreeNode node={tree} depth={0} excludedFolders={excludedFolders} onToggle={onToggle} defaultOpen />
      </div>
      {excludedCount > 0 && (
        <div className="folder-filter-status" role="status">
          {excludedCount} folder{excludedCount > 1 ? 's' : ''} protected — files inside will not be deleted
        </div>
      )}
    </div>
  );
}
