import { FileCode2, FileJson, FileText } from 'lucide-react';

const ICONS = {
  js: FileCode2, jsx: FileCode2, mjs: FileCode2, cjs: FileCode2, ts: FileCode2, tsx: FileCode2, mts: FileCode2, cts: FileCode2, vue: FileCode2,
  json: FileJson,
};

export default function FileIcon({ path, className = 'size-3.5' }) {
  const Icon = ICONS[path.split('.').pop()] ?? FileText;
  return <Icon className={`shrink-0 ${className}`} aria-hidden />;
}
