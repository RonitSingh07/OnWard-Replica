import { useState } from 'react';
import { Link } from 'react-router-dom';
import { scoresByPeriod } from '../../lib/profile.js';

const SHOWN = 12;
const VIEWS = [
  { id: 'ticket', label: 'Tickets' },
  { id: 'week', label: 'Weeks' },
  { id: 'month', label: 'Months' },
];

/** The last twelve scores (or weekly or monthly averages) as bars, oldest on the left, with the average as a line. */
export default function ScoreTrend({ history }) {
  const [view, setView] = useState('ticket');
  const [hovered, setHovered] = useState(null);
  const bars = (view === 'ticket' ? ticketBars(history) : periodBars(history, view)).slice(-SHOWN);
  const average = bars.length ? Math.round(bars.reduce((sum, bar) => sum + bar.value, 0) / bars.length) : 0;
  const focus = bars.find((bar) => bar.key === hovered) ?? bars.at(-1);

  return (
    <section className="rounded-2xl border border-line bg-paper-2 p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Score trend</h2>
        <div className="flex rounded-full bg-paper-3 p-0.5" role="group" aria-label="Show scores per">
          {VIEWS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={view === item.id}
              onClick={() => {
                setView(item.id);
                setHovered(null);
              }}
              className={`rounded-full px-2.5 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                view === item.id ? 'bg-paper-2 text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {bars.length === 0 ? (
        <p className="grid h-36 place-items-center rounded-xl bg-paper text-center text-sm text-muted">
          Your scores will show here.
        </p>
      ) : (
        <>
          <div className="relative h-36 border-b border-line" onMouseLeave={() => setHovered(null)}>
            <span
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-3/40"
              style={{ bottom: `${average}%` }}
              aria-hidden
            />
            <ol key={view} className="absolute inset-0 flex items-end gap-1.5">
              {Array.from({ length: SHOWN - bars.length }, (_, index) => (
                <li key={`empty-${index}`} className="h-full flex-1" aria-hidden />
              ))}
              {bars.map((bar, index) => (
                <li key={bar.key} className="flex h-full flex-1 items-end">
                  <TrendBar
                    bar={bar}
                    index={index}
                    dimmed={Boolean(hovered) && hovered !== bar.key}
                    onFocus={() => setHovered(bar.key)}
                  />
                </li>
              ))}
            </ol>
          </div>
          <p className="mt-2 flex items-center justify-between gap-2 text-xs" aria-live="polite">
            <span className="min-w-0 truncate text-muted">
              {focus.code && <span className="font-mono text-ink-2">{focus.code}</span>} {focus.label}
            </span>
            <span className="shrink-0 font-display text-base font-semibold tabular-nums text-ink">{focus.value}</span>
          </p>
        </>
      )}
    </section>
  );
}

function TrendBar({ bar, index, dimmed, onFocus }) {
  const look = {
    className: `block w-full origin-bottom rounded-t-md transition-[filter,opacity] motion-safe:animate-[grow-up_700ms_cubic-bezier(.2,.8,.2,1)_both] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      bar.muted ? 'bg-bad/50' : 'bg-accent'
    } ${dimmed ? 'opacity-45' : ''}`,
    style: { height: `${Math.max(3, bar.value)}%`, animationDelay: `${index * 50}ms` },
    'aria-label': `${bar.code ?? bar.label}, score ${bar.value}`,
    onMouseEnter: onFocus,
    onFocus,
  };
  return bar.to ? <Link to={bar.to} {...look} /> : <span role="img" {...look} />;
}

function ticketBars(history) {
  return history.slice(0, SHOWN).reverse().map((entry) => ({
    key: entry.sessionId,
    value: entry.score.total,
    muted: !entry.resolved,
    code: entry.issueId,
    label: entry.title,
    to: `/sessions/${entry.sessionId}/review`,
  }));
}

function periodBars(history, period) {
  const format = period === 'month' ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' };
  return scoresByPeriod(history, period).map(({ key, start, tickets, average }) => ({
    key,
    value: average,
    label: `${period === 'week' ? 'Week of ' : ''}${start.toLocaleDateString('en-IN', format)}, ${tickets} ${
      tickets === 1 ? 'ticket' : 'tickets'
    }`,
  }));
}
