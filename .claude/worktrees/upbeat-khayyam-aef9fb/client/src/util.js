export function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

export function formatDate(d) {
  if (!d) return '—';
  const date = new Date(d);
  return (
    date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) +
    ' ' +
    date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  );
}

export const PREVIEWABLE = {
  image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp'],
  pdf: ['.pdf'],
  text: ['.txt', '.md', '.json', '.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.xml', '.csv', '.log', '.sh', '.py'],
  video: ['.mp4', '.mov', '.webm'],
  audio: ['.mp3', '.wav', '.ogg', '.m4a'],
  // .heic/.heif intentionally excluded — most browsers won't render them.
};

export function previewType(filename) {
  const ext = filename.toLowerCase().slice(filename.lastIndexOf('.'));
  for (const [type, exts] of Object.entries(PREVIEWABLE)) {
    if (exts.includes(ext)) return type;
  }
  return null;
}

export function suggestKeeper(files) {
  return [...files].sort((a, b) => {
    const dirDiff = a.dir.length - b.dir.length;
    if (dirDiff !== 0) return dirDiff;
    return a.name.length - b.name.length;
  })[0];
}

export function isDirExcluded(dir, excludedFolders) {
  for (const excl of excludedFolders) {
    if (dir === excl || dir.startsWith(excl + '/')) return true;
  }
  return false;
}
