import { SCORE_PARTS } from '../../components/score/ScoreVisuals.jsx';
import { DIFFICULTIES, DIFFICULTY_LABELS, ROLES } from '../../lib/constants.js';
import { groupScores, practiceMinutes, skillAverages } from '../../lib/profile.js';
import { formatMinutes } from '../../lib/time.js';

const roleTitle = (id) => ROLES.find((role) => role.id === id)?.title ?? id;

/** Where the points come from: each part of the score, then the average by difficulty and by role. */
export default function Breakdown({ history }) {
  if (history.length === 0) return null;
  const practice = practiceMinutes(history);
  const hints = history.reduce((sum, entry) => sum + (entry.hintsUsed ?? 0), 0);

  return (
    <section className="rounded-2xl border border-line bg-paper-2 p-4">
      <header className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="mr-auto font-display text-base font-semibold">Score breakdown</h2>
        <p className="text-xs text-muted">
          {practice.tickets > 0 && `${formatMinutes(practice.minutes)} of practice, `}
          {hints} {hints === 1 ? 'hint' : 'hints'} used
        </p>
      </header>
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-3">
        <Group title="Skills, share of points earned">
          {skillAverages(history, SCORE_PARTS).map((skill) => (
            <Bar key={skill.id} label={skill.label} value={skill.percent} shown={`${skill.percent}%`} />
          ))}
        </Group>
        <Group title="Average score by difficulty">
          {groupScores(history, 'difficulty', DIFFICULTIES.map((item) => item.id)).map((group) => (
            <ScoreBar key={group.id} label={DIFFICULTY_LABELS[group.id]} group={group} />
          ))}
        </Group>
        <Group title="Average score by role">
          {groupScores(history, 'roleId', ROLES.map((item) => item.id)).map((group) => (
            <ScoreBar key={group.id} label={roleTitle(group.id)} group={group} />
          ))}
        </Group>
      </div>
    </section>
  );
}

function Group({ title, children }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2.5 text-xs text-muted">{title}</h3>
      <ul className="space-y-3">{children}</ul>
    </div>
  );
}

function ScoreBar({ label, group }) {
  return (
    <Bar
      label={label}
      value={group.average}
      shown={String(group.average)}
      note={`${group.resolved} of ${group.tickets} resolved`}
    />
  );
}

function Bar({ label, value, shown, note }) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-2 text-sm">
        <span className="truncate text-ink-2">{label}</span>
        <span className="font-display font-semibold tabular-nums">{shown}</span>
      </p>
      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-paper-3" aria-hidden>
        <span className="block h-full rounded-full bg-accent" style={{ width: `${value}%` }} />
      </span>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </li>
  );
}
