import { REJECTIONS } from './content.js';

const STEPS = [
  { key: 'matching', label: 'Match the search' },
  { key: 'read', label: 'Read from GitHub' },
  { key: 'suitable', label: 'Pass licence and theme' },
  { key: 'inspected', label: 'Inspected' },
  { key: 'checked', label: 'Past fixes tried in the sandbox' },
  { key: 'kept', label: 'Ready to solve' },
];

/** How many repositories reached each step of the latest search, and why the others were left out. */
export default function SearchProgress({ run, running }) {
  const order = Object.keys(REJECTIONS);
  const rejections = Object.entries(run.rejections).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));

  return (
    <section aria-label="Latest search" className="rounded-2xl border border-line bg-paper-2 p-4 sm:p-5">
      <ol className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
        {STEPS.map(({ key, label }) => (
          <li key={key} className="border-l-2 border-line pl-3 last:border-accent">
            <p className="font-display text-2xl font-semibold leading-none tabular-nums">{(run.counts[key] ?? 0).toLocaleString('en-IN')}</p>
            <p className="mt-1.5 text-xs leading-snug text-muted">{label}</p>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-muted" role="status">
        {running ? stageText(run) : 'A random sample of the suitable ones is inspected.'}
      </p>
      {rejections.length > 0 && (
        <details className="mt-3 border-t border-line pt-3 text-sm">
          <summary className="w-fit cursor-pointer rounded-md text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            Why projects were left out
          </summary>
          <ul className="mt-3 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {rejections.map(([reason, count]) => (
              <li key={reason} className="flex justify-between gap-3 text-[13px]">
                <span className="text-ink-2">{REJECTIONS[reason] ?? reason}</span>
                <span className="tabular-nums text-muted">{count}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function stageText(run) {
  if (run.status === 'queued') return 'Waiting for another search to finish.';
  if (run.stage === 'search') return 'Searching GitHub.';
  if (run.stage === 'sandbox') return 'Running a past fix and its tests in the sandbox. This takes a few minutes for the whole search.';
  return 'Reading files, licences and past fixes.';
}
