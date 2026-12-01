import { ExternalLink, Scale, Star } from 'lucide-react';
import { DIFFICULTY_LABELS } from '../../lib/constants.js';

/** One repository that passed the automatic checks: where it is from, what it is made of, and the changes found in it. */
export default function RepositoryCard({ repo, level }) {
  const { facts } = repo;
  const changes = repo.changes.filter((change) => level === 'any' || change.level === level);
  const made = [...facts.frameworks, facts.testRunner, facts.packageManager, ...facts.subsystems].filter(Boolean);

  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-line bg-paper-2 p-5">
      <p className="mb-2.5 flex flex-wrap gap-1.5 text-xs">
        <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-ink">Awaiting sandbox check</span>
        <span className="rounded-md bg-paper-3 px-1.5 py-0.5 text-ink-2">{DIFFICULTY_LABELS[repo.level]} to navigate</span>
      </p>
      <h3 className="font-display text-lg font-semibold leading-snug">
        <a
          href={repo.url}
          target="_blank"
          rel="noreferrer"
          className="break-words rounded-md underline decoration-line underline-offset-4 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          {repo.fullName}
          <ExternalLink className="ml-1.5 inline size-4 text-muted" aria-label="(opens GitHub)" />
        </a>
      </h3>
      {repo.description && <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-2">{repo.description}</p>}

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
        <li className="flex items-center gap-1.5">
          <Star className="size-3.5 text-muted" aria-hidden />
          {repo.stars.toLocaleString('en-IN')} stars
        </li>
        <li className="flex items-center gap-1.5">
          <Scale className="size-3.5 text-muted" aria-hidden />
          {repo.license}
        </li>
        <li>
          {facts.sourceFiles} source and {facts.testFiles} test files
        </li>
      </ul>
      {made.length > 0 && <p className="mt-2 text-[13px] text-muted">{made.join(', ')}</p>}

      <div className="mt-auto pt-4">
        <div className="border-t border-line pt-3.5">
          <h4 className="text-xs text-muted">Past fixes that could become tickets, by size</h4>
          <ul className="mt-2 space-y-1.5">
            {changes.map((change, index) => (
              <li key={index} className="flex items-baseline gap-3 text-sm">
                <span className="w-16 shrink-0 font-medium">{DIFFICULTY_LABELS[change.level]}</span>
                <span className="text-ink-2">
                  {change.lines} {change.lines === 1 ? 'line' : 'lines'} in {change.files} {change.files === 1 ? 'file' : 'files'}, with tests
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Checked at commit <span className="font-mono">{repo.commit.slice(0, 7)}</span>
          </p>
        </div>
      </div>
    </li>
  );
}
