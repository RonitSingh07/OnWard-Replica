import { ArrowRight, CheckCircle2, FileCode2, FlaskConical, Lightbulb, Loader2, Play, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { tasksApi } from '../../api/tasksApi.js';
import AppBar from '../../components/layout/AppBar.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import { openSignIn, useAccount } from '../../lib/account.js';
import { DIFFICULTY_LABELS, ROLES } from '../../lib/constants.js';
import { readReturnPoint } from '../../lib/lastSession.js';
import { useProfile } from '../../lib/profile.js';
import { pathForSession } from '../../lib/sessionRoutes.js';
import { formatMinutes, timeAgo } from '../../lib/time.js';

const roleTitle = (id) => ROLES.find((role) => role.id === id)?.title ?? id;

/** My tasks, route `/tasks`: the account's unfinished tickets to continue, and the finished ones. */
export default function TasksPage() {
  const { user } = useProfile();
  const { ready } = useAccount();

  return (
    <div className="min-h-dvh bg-paper font-ui text-ink">
      <AppBar />
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <header className="mb-6 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto font-display text-3xl font-semibold tracking-tight">My tasks</h1>
          <Link
            to="/?start"
            className="flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-ink hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <Play className="size-4" aria-hidden /> Start a new ticket
          </Link>
        </header>
        {user ? <AccountTasks key={user.id} user={user} /> : ready ? <GuestTasks /> : <Loading />}
      </main>
    </div>
  );
}

function AccountTasks({ user }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let current = true;
    const load = () =>
      tasksApi
        .list()
        .then((result) => {
          if (!current) return;
          setData(result);
          setError(null);
        })
        .catch((loadError) => current && setError(loadError));
    // Coming back from a ticket in another tab shows its newest state.
    const onVisible = () => document.visibilityState === 'visible' && load();
    load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user.id]);

  if (error?.code === 'SIGN_IN_REQUIRED') return <GuestTasks />;
  if (error && !data) return <ErrorBanner error={error} />;
  if (!data) return <Loading />;

  const open = data.tasks.filter((task) => task.status !== 'submitted');
  const done = data.tasks.filter((task) => task.status === 'submitted');

  return (
    <div className="space-y-9">
      <section aria-labelledby="open-title">
        <SectionHead id="open-title" title="In progress" count={open.length} />
        {open.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-5 py-8 text-center text-sm text-muted">
            Nothing unfinished. Start a new ticket and it waits for you here until you submit it.
          </p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {open.map((task) => (
              <OpenTask key={task.id} task={task} />
            ))}
          </ul>
        )}
      </section>

      {done.length > 0 && (
        <section aria-labelledby="done-title">
          <SectionHead id="done-title" title="Completed" count={done.length} />
          <ol className="divide-y divide-line rounded-2xl border border-line bg-paper-2 px-2">
            {done.map((task) => (
              <DoneTask key={task.id} task={task} />
            ))}
          </ol>
        </section>
      )}

      {!data.permanent && (
        <p className="text-xs text-muted">
          This server keeps tickets in temporary files. They are lost when it restarts, until a database is connected.
        </p>
      )}
    </div>
  );
}

function SectionHead({ id, title, count }) {
  return (
    <h2 id={id} className="mb-3 flex items-baseline gap-2 font-display text-lg font-semibold">
      {title} <span className="text-sm font-normal tabular-nums text-muted">{count}</span>
    </h2>
  );
}

function OpenTask({ task }) {
  const briefing = task.status === 'briefing';
  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-line bg-paper-2 p-5">
      <TaskTags task={task} />
      <h3 className="mt-2.5 font-display text-lg font-semibold leading-snug">{task.title}</h3>
      <p className="mt-0.5 text-sm text-muted">
        {task.simulationName}, {roleTitle(task.roleId)}
      </p>

      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
        {briefing ? (
          <li>Work not started yet</li>
        ) : (
          <>
            <Fact icon={FileCode2}>
              {task.changedFiles} {task.changedFiles === 1 ? 'file' : 'files'} changed
            </Fact>
            <Fact icon={FlaskConical}>
              {task.lastRun ? `${task.lastRun.passed} of ${task.lastRun.total} checks pass` : 'Tests not run yet'}
            </Fact>
            {task.hintsUsed > 0 && (
              <Fact icon={Lightbulb}>
                {task.hintsUsed} {task.hintsUsed === 1 ? 'hint' : 'hints'}
              </Fact>
            )}
          </>
        )}
      </ul>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-muted">
          Worked on {timeAgo(task.lastActiveAt)}
          {task.version > 1 && `, ${task.version - 1} ${task.version === 2 ? 'save' : 'saves'}`}
        </p>
        <Link
          to={pathForSession(task)}
          aria-label={`Continue ${task.issueId}`}
          className="flex h-9 items-center gap-2 rounded-full bg-ink px-4 text-sm font-medium text-paper-2 hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          Continue <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </li>
  );
}

function DoneTask({ task }) {
  const link =
    'rounded-md px-2 py-1 text-sm font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-accent';
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-4">
      {task.resolved ? (
        <CheckCircle2 className="size-5 shrink-0 text-ok" aria-label="Resolved" />
      ) : (
        <XCircle className="size-5 shrink-0 text-bad" aria-label="Not resolved" />
      )}
      <div className="min-w-0 flex-1 basis-60">
        <h3 className="text-sm font-medium">{task.title}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <TaskTags task={task} />
          <span>{formatMinutes(task.minutes)}</span>
          <span>{timeAgo(task.submittedAt)}</span>
        </div>
      </div>
      <div className="flex w-full items-center justify-between gap-4 pl-9 sm:w-auto sm:pl-0">
      <span className="font-display text-2xl font-semibold tabular-nums" aria-label={`Score ${task.score}`}>
        {task.score}
      </span>
      <div className="flex gap-1">
        <Link to={pathForSession(task)} className={link} aria-label={`Review of ${task.issueId}`}>
          Review
        </Link>
        {task.recordId && (
          <Link to={`/records/${task.recordId}`} className={link} aria-label={`Work record of ${task.issueId}`}>
            Work record
          </Link>
        )}
      </div>
      </div>
    </li>
  );
}

function TaskTags({ task }) {
  return (
    <p className="flex flex-wrap gap-1.5 text-xs">
      <span className="rounded-md bg-ink px-1.5 py-0.5 font-mono text-paper-2">{task.issueId}</span>
      <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-ink">
        {DIFFICULTY_LABELS[task.difficulty] ?? task.difficulty}
      </span>
      <span className="rounded-md bg-paper-3 px-1.5 py-0.5 text-ink-2">{task.area}</span>
    </p>
  );
}

function Fact({ icon: Icon, children }) {
  return (
    <li className="flex items-center gap-1.5">
      <Icon className="size-4 text-muted" aria-hidden /> {children}
    </li>
  );
}

function GuestTasks() {
  const [{ active }] = useState(readReturnPoint);
  return (
    <div className="max-w-xl rounded-2xl border border-line bg-paper-2 p-6">
      <h2 className="font-display text-xl font-semibold">Sign in to keep every ticket</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        Your code, chats and test runs are saved to your account, so you can stop and continue on any device. As a guest, only
        your latest ticket is remembered, in this browser.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => openSignIn('/tasks')}
          className="h-10 rounded-full bg-ink px-5 text-sm font-medium text-paper-2 hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          Sign in
        </button>
        {active && (
          <Link
            to={pathForSession(active)}
            className="flex h-10 items-center rounded-full border border-line px-5 text-sm font-medium hover:border-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
          >
            Continue {active.issueId}
          </Link>
        )}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="grid place-items-center py-20">
      <Loader2 className="size-6 animate-spin text-faint" aria-label="Loading" />
    </div>
  );
}
