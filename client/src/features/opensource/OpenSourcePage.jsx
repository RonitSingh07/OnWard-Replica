import { Loader2, Search, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { discoveryApi } from '../../api/discoveryApi.js';
import AppBar from '../../components/layout/AppBar.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import { openSignIn } from '../../lib/account.js';
import { DIFFICULTIES } from '../../lib/constants.js';
import { useProfile } from '../../lib/profile.js';
import { timeAgo } from '../../lib/time.js';
import { LANGUAGE_CHOICES, ROLE_CHOICES, searchError } from './content.js';
import RepositoryCard from './RepositoryCard.jsx';
import SearchProgress from './SearchProgress.jsx';

const POLL_MS = 1500;
const LEVEL_CHOICES = [{ id: 'any', label: 'Any level' }, ...DIFFICULTIES];
const isRunning = (run) => run?.status === 'queued' || run?.status === 'running';

/** Open source, route `/open-source`: searches GitHub for a role and language, and shows what passed the checks. */
export default function OpenSourcePage() {
  const { user } = useProfile();
  const [roleId, setRoleId] = useState('backend-developer');
  const [language, setLanguage] = useState('javascript');
  const [level, setLevel] = useState('any');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);
  const key = `${roleId}:${language}`;

  const load = useCallback(async () => {
    const result = await discoveryApi.get({ roleId, language });
    return { key, ...result };
  }, [roleId, language, key]);

  useEffect(() => {
    let current = true;
    setData(null);
    setError(null);
    load()
      .then((result) => current && setData(result))
      .catch((loadError) => current && setError(loadError));
    return () => {
      current = false;
    };
  }, [load]);

  // While a search runs, its progress is read again every moment.
  const running = data?.key === key && isRunning(data.run);
  useEffect(() => {
    if (!running) return undefined;
    let current = true;
    const timer = setInterval(() => {
      load()
        .then((result) => current && setData(result))
        .catch(() => {});
    }, POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [running, load]);

  async function search() {
    setStarting(true);
    setError(null);
    try {
      const result = await discoveryApi.start({ roleId, language });
      // The student may have switched to another role or language meanwhile.
      setData((shown) => (shown?.key === key ? { key, ...result } : shown));
    } catch (startError) {
      if (startError.code === 'SIGN_IN_REQUIRED') openSignIn('/open-source');
      else setError(startError);
    } finally {
      setStarting(false);
    }
  }

  const shown = (data?.repositories ?? []).filter(
    (repo) => level === 'any' || repo.tickets.some((ticket) => ticket.level === level),
  );

  return (
    <div className="min-h-dvh bg-paper font-ui text-ink">
      <AppBar />
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Open source</h1>
        <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-2">
          Real projects, found on GitHub for your role. OnWard checks the licence, tests and history of each one, then proves past
          fixes in a sandbox. Each one that works becomes a ticket you can solve here.
        </p>

        <section
          aria-label="Search"
          className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-4 rounded-2xl border border-line bg-paper-2 p-4 sm:p-5"
        >
          <Choice label="Role" options={ROLE_CHOICES} value={roleId} onChange={setRoleId} />
          <Choice label="Language" options={LANGUAGE_CHOICES} value={language} onChange={setLanguage} />
          <button
            type="button"
            onClick={user ? search : () => openSignIn('/open-source')}
            disabled={starting || running || (user && data?.configured === false)}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-ink hover:bg-accent-strong disabled:opacity-50 sm:ml-auto sm:w-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {starting || running ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Search className="size-4" aria-hidden />
            )}
            {running ? 'Searching GitHub' : user ? 'Search GitHub' : 'Sign in to search'}
          </button>
        </section>

        <div className="mt-4 space-y-4">
          <ErrorBanner error={error} />
          {data?.configured === false && (
            <p className="rounded-lg bg-accent-soft px-4 py-3 text-sm">Open-source search is not set up on this server yet.</p>
          )}
          {data?.run && <SearchProgress run={data.run} running={running} />}
          {data?.run?.error && (
            <p role="alert" className="rounded-lg bg-accent-soft px-4 py-3 text-sm">
              {searchError(data.run.error)}
            </p>
          )}
        </div>

        {!data && !error && (
          <div className="grid place-items-center py-16">
            <Loader2 className="size-6 animate-spin text-faint" aria-label="Loading" />
          </div>
        )}

        {data && (
          <section aria-labelledby="found-title" className="mt-8">
            <header className="mb-3 flex flex-wrap items-center gap-3">
              <h2 id="found-title" className="mr-auto font-display text-lg font-semibold">
                Ready to solve <span className="text-sm font-normal tabular-nums text-muted">{shown.length}</span>
              </h2>
              {data.repositories.length > 0 && (
                <Choice label="Level" hideLabel options={LEVEL_CHOICES} value={level} onChange={setLevel} />
              )}
            </header>

            {data.repositories.length > 0 && (
              <p className="mb-4 flex items-start gap-2 text-[13px] leading-relaxed text-ink-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <span className="max-w-[80ch]">
                  Project code only runs inside an isolated engine with no files, network or keys. Sign in to keep your work under My tasks.
                  You work on a copy: nothing is sent to the original project.
                </span>
              </p>
            )}

            {shown.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-5 py-10 text-center text-sm text-muted">
                {emptyText({ data, running, level })}
              </p>
            ) : (
              <ul className="grid gap-4 lg:grid-cols-2">
                {shown.map((repo) => (
                  <RepositoryCard key={repo.id} repo={repo} level={level} />
                ))}
              </ul>
            )}
            {data.run?.finishedAt && (
              <p className="mt-4 text-xs text-muted">Last search {timeAgo(data.run.finishedAt)}</p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

function emptyText({ data, running, level }) {
  if (running) return 'Projects appear here as they pass.';
  if (data.repositories.length > 0 && level !== 'any') return 'No ticket at this level yet. Try another level or search again.';
  if (data.run) return 'None worked this time. The next search tries other topics and sizes.';
  return 'No search yet for this role and language.';
}

function Choice({ label, hideLabel = false, options, value, onChange }) {
  return (
    <div>
      {!hideLabel && <p className="mb-1.5 text-xs text-muted">{label}</p>}
      <div className="flex w-fit flex-wrap rounded-full bg-paper-3 p-0.5" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            className={`h-9 rounded-full px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
              value === option.id ? 'bg-paper-2 text-ink shadow-sm' : 'text-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
