import { GitBranch, PanelsTopLeft, Server, SquareTerminal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { discoveryApi } from '../../../api/discoveryApi.js';
import { sessionsApi } from '../../../api/sessionsApi.js';
import { tasksApi } from '../../../api/tasksApi.js';
import { simulationsApi } from '../../../api/simulationsApi.js';
import { openSignIn } from '../../../lib/account.js';
import { useProfile } from '../../../lib/profile.js';
import { pathForSession } from '../../../lib/sessionRoutes.js';
import { DIFFICULTIES } from '../content.js';

const ROLE_OPTIONS = [
  {
    id: 'frontend-developer',
    title: 'Frontend developer',
    line: 'Components, state, accessibility',
    Icon: PanelsTopLeft,
  },
  { id: 'backend-developer', title: 'Backend developer', line: 'APIs, business rules, data', Icon: Server },
];

const SOURCE_OPTIONS = [
  { id: 'onward', title: 'OnWard tasks', line: 'Our own apps, with planned tickets', Icon: SquareTerminal },
  { id: 'open-source', title: 'Open source', line: 'Real past bugs in GitHub projects', Icon: GitBranch },
];
const LANGUAGES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
];

/**
 * The start form, in a native <dialog> so focus and Escape work for free. Guests pick where the task comes
 * from, a role and a difficulty (and a language for open source) and go, with an optional name for the record. Signed in, the account's name is used.
 */
export default function StartDialog({ open, initialDifficulty = 'easy', initialRole, initialSource = 'onward', onClose }) {
  const dialogRef = useRef(null);
  const navigate = useNavigate();
  const { user } = useProfile();
  const [studentName, setStudentName] = useState('');
  const [difficulty, setDifficulty] = useState('easy');
  const [roleId, setRoleId] = useState(initialRole ?? 'frontend-developer');
  const [source, setSource] = useState(initialSource);
  const [language, setLanguage] = useState('typescript');
  const [ready, setReady] = useState(null);
  const [simulations, setSimulations] = useState([]);
  const [unfinished, setUnfinished] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !dialog.open) {
      setDifficulty(initialDifficulty);
      setRoleId(initialRole ?? (initialSource === 'open-source' ? 'backend-developer' : 'frontend-developer'));
      setSource(initialSource);
      setError(null);
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, initialDifficulty, initialRole, initialSource]);

  useEffect(() => {
    if (!open || source !== 'open-source') return;
    discoveryApi
      .ready()
      .then((data) => setReady(data.ready))
      .catch(() => setReady(null));
  }, [open, source]);

  // The codebase names are a nice-to-have; the form works without them.
  useEffect(() => {
    if (!open || simulations.length > 0) return;
    simulationsApi
      .list()
      .then((data) => setSimulations(data.simulations))
      .catch(() => {});
  }, [open, simulations.length]);

  useEffect(() => {
    if (!open || !user) return;
    tasksApi
      .list()
      .then(({ tasks }) => setUnfinished(tasks.filter((task) => task.status !== 'submitted').length))
      .catch(() => {});
  }, [open, user?.id]);

  const roleApps = simulations.filter((simulation) => simulation.roleId === roleId);
  const ticketCount = roleApps.reduce((total, simulation) => total + simulation.issueCount, 0);

  const openSource = source === 'open-source';
  // Null until known, so nothing is disabled on a guess.
  const readyHere = openSource && ready ? (ready[roleId]?.[language] ?? { easy: 0, medium: 0, hard: 0 }) : null;
  const noneReady = readyHere !== null && readyHere[difficulty] === 0;

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const name = studentName.trim().length >= 2 ? studentName.trim() : 'Guest';
      const { session } = openSource
        ? await discoveryApi.startAny({ studentName: name, difficulty, roleId, language })
        : await sessionsApi.create({ studentName: name, difficulty, roleId });
      navigate(pathForSession(session));
    } catch (createError) {
      setError(createError);
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="start-title"
      onClose={onClose}
      onClick={(event) => event.target === dialogRef.current && onClose()}
    >
      <form className="dialog__body" onSubmit={handleSubmit}>
        <header className="dialog__head">
          <h2 id="start-title">Start a ticket</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>

        {user ? (
          <p className="dialog__role">
            Signed in as <strong>{user.name}</strong>. This ticket is saved to your account.
            {unfinished > 0 && (
              <>
                {' '}
                You have {unfinished} unfinished {unfinished === 1 ? 'ticket' : 'tickets'} in{' '}
                <Link to="/tasks">My tasks</Link>; starting another keeps {unfinished === 1 ? 'it' : 'them'}.
              </>
            )}
          </p>
        ) : (
          <label className="field">
            <span className="field__label">Your name, for the work record (optional)</span>
            <input
              name="name"
              autoComplete="name"
              maxLength={60}
              placeholder="Guest"
              value={studentName}
              onChange={(event) => setStudentName(event.target.value)}
            />
          </label>
        )}

        <fieldset className="choice">
          <legend className="field__label">Tasks from</legend>
          <div className="rolepick">
            {SOURCE_OPTIONS.map(({ id, title, line, Icon }) => (
              <label key={id} className="rolepick__option">
                <input type="radio" name="source" value={id} checked={source === id} onChange={() => setSource(id)} />
                <span className="rolepick__card">
                  <Icon aria-hidden="true" />
                  <span className="rolepick__title">{title}</span>
                  <span className="rolepick__line">{line}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="choice">
          <legend className="field__label">Role</legend>
          <div className="rolepick">
            {ROLE_OPTIONS.map(({ id, title, line, Icon }) => (
              <label key={id} className="rolepick__option">
                <input type="radio" name="role" value={id} checked={roleId === id} onChange={() => setRoleId(id)} />
                <span className="rolepick__card">
                  <Icon aria-hidden="true" />
                  <span className="rolepick__title">{title}</span>
                  <span className="rolepick__line">{line}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {openSource && (
          <fieldset className="choice">
            <legend className="field__label">Language</legend>
            <div className="segmented">
              {LANGUAGES.map((option) => (
                <label key={option.id} className="segmented__option">
                  <input
                    type="radio"
                    name="language"
                    value={option.id}
                    checked={language === option.id}
                    onChange={() => setLanguage(option.id)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset className="choice">
          <legend className="field__label">Difficulty</legend>
          <div className="segmented">
            {DIFFICULTIES.map((option) => (
              <label key={option.id} className="segmented__option">
                <input
                  type="radio"
                  name="difficulty"
                  value={option.id}
                  checked={difficulty === option.id}
                  onChange={() => setDifficulty(option.id)}
                />
                <span>
                  {option.label}
                  {readyHere && <small> ({readyHere[option.id]})</small>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {openSource && (
          <p className="dialog__role" aria-live="polite">
            {noneReady
              ? 'Nothing is ready for this choice yet. Pick a difficulty with a number above 0, or another language.'
              : 'You get a real bug from a GitHub project, with hidden checks. You work on a copy.'}{' '}
            <Link to="/open-source">See all projects</Link>.
          </p>
        )}

        {!openSource && roleApps.length > 0 && (
          <p className="dialog__role">
            {ticketCount} tickets across {roleApps.map((simulation) => simulation.name).join(', ')}. You get one at
            random.
          </p>
        )}

        {error && (
          <p className="dialog__error" role="alert">
            {error.message}
          </p>
        )}

        <button type="submit" className="key key--primary key--wide" disabled={submitting || noneReady}>
          {submitting ? (openSource ? 'Fetching the project…' : 'Writing your ticket…') : 'Get my ticket'}
        </button>
        {!user && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              onClose();
              openSignIn('/?start');
            }}
          >
            Sign in to keep your progress
          </button>
        )}
      </form>
    </dialog>
  );
}
