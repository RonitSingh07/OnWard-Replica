import { GitCompareArrows } from 'lucide-react';

/** The same file was saved from another tab or device. Nothing is overwritten until the student chooses. */
export default function ConflictBanner({ conflict, busy, onResolve }) {
  const button =
    'h-8 shrink-0 rounded-md px-3 text-[13px] font-medium disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-accent-soft px-4 py-2 font-ui text-sm text-ink"
    >
      <GitCompareArrows className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 basis-64">
        <span className="break-all font-mono text-xs">{conflict.path}</span> was saved from another tab or device. Your edits
        here are not saved yet.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => onResolve('theirs')}
        className={`${button} border border-line bg-paper-2 hover:border-ink-3`}
      >
        Use the other version
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onResolve('mine')}
        className={`${button} bg-ink text-paper-2 hover:bg-ink-2`}
      >
        Keep my version
      </button>
    </div>
  );
}
