import { ArrowRight, ExternalLink, Loader2, Scale, Star } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { discoveryApi } from '../../api/discoveryApi.js';
import { DIFFICULTY_LABELS } from '../../lib/constants.js';
import { pathForSession } from '../../lib/sessionRoutes.js';

/** One repository that passed the automatic checks: where it is from, what it is made of, and the tickets in it. */
export default function RepositoryCard({ repo, level }) {
  const { facts } = repo;
  const tickets = repo.tickets.filter((ticket) => level === 'any' || ticket.level === level);
  const made = [...facts.frameworks, facts.testRunner, facts.packageManager, ...facts.subsystems].filter(Boolean);

  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-line bg-paper-2 p-5">
      <p className="mb-2.5 flex flex-wrap gap-1.5 text-xs">
        <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-ink">Checked in the sandbox</span>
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
          <h4 className="text-xs text-muted">{tickets.length === 1 ? 'Ticket' : 'Tickets'}</h4>
          <ul className="mt-2 divide-y divide-line">
            {tickets.map((ticket) => (
              <TicketRow key={ticket.id} ticket={ticket} />
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Read at commit <span className="font-mono">{repo.commit.slice(0, 7)}</span>
          </p>
        </div>
      </div>
    </li>
  );
}

const ACTIONS = { briefing: 'Continue', in_progress: 'Continue', submitted: 'Try again' };

/** One ticket. Starting it opens the briefing; begun work is continued where it was left. */
function TicketRow({ ticket }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const { session } = await discoveryApi.startTicket(ticket.id);
      return navigate(pathForSession(session));
    } catch (startError) {
      setError(startError);
      return setBusy(false);
    }
  }

  return (
    <li className="py-3 first:pt-1 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="break-words text-[15px] font-medium leading-snug">{ticket.title}</p>
          <p className="mt-1 text-[13px] text-muted">
            {DIFFICULTY_LABELS[ticket.level]}, {ticket.files} {ticket.files === 1 ? 'file' : 'files'}, {ticket.checks} hidden{' '}
            {ticket.checks === 1 ? 'check' : 'checks'}
            {ticket.session?.status === 'submitted' && ', submitted'}
          </p>
        </div>
        <button
          type="button"
          onClick={start}
          disabled={busy}
          aria-label={`${ACTIONS[ticket.session?.status] ?? 'Start'}: ${ticket.title}`}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-ink hover:bg-accent-strong disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {ACTIONS[ticket.session?.status] ?? 'Start'}
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {error.message}
        </p>
      )}
    </li>
  );
}
