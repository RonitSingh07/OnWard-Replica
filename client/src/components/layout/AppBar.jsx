import { Link } from 'react-router-dom';
import { ROLES } from '../../lib/constants.js';
import { openSignIn } from '../../lib/account.js';
import { guestProfile, useProfile } from '../../lib/profile.js';
import Avatar from '../account/Avatar.jsx';
import Mark from '../brand/Mark.jsx';

/** The dark OnWard bar above the briefing and results pages: logo, where you are, and the page's actions. */
export default function AppBar({ session, note, children }) {
  const { user, profile: saved, history } = useProfile();
  const profile = saved ?? guestProfile(history);
  const role = session ? (ROLES.find((item) => item.id === session.roleId)?.title ?? session.roleId) : null;

  return (
    <header className="sticky top-0 z-10 bg-ink font-ui text-paper-2 print:hidden">
      <div className="mx-auto flex h-12 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-2 rounded-md py-1 font-display text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-accent"
          aria-label="OnWard home"
        >
          <Mark className="size-6" ringClassName="fill-paper-2" arrowClassName="fill-accent" />
          <span className="hidden sm:inline">OnWard</span>
        </Link>
        {session && (
          <>
            <span className="hidden h-5 w-px bg-ink-3 sm:block" aria-hidden />
            <p className="hidden min-w-0 flex-col leading-tight sm:flex">
              <span className="truncate text-[13px] font-medium">{session.simulationName}</span>
              <span className="truncate text-[11px] text-faint">{role}</span>
            </p>
          </>
        )}
        <span className="flex-1" />
        {note && <span className="hidden text-xs text-faint md:inline">{note}</span>}
        {children}
        {!session && (
          <Link
            to="/open-source"
            className="flex h-8 shrink-0 items-center rounded-md px-2.5 text-sm font-medium text-paper-2 hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-accent"
          >
            Open source
          </Link>
        )}
        {user && (
          <Link
            to="/tasks"
            className="flex h-8 shrink-0 items-center rounded-md px-2.5 text-sm font-medium text-paper-2 hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-accent"
          >
            My tasks
          </Link>
        )}
        {!user && (
          <button
            type="button"
            onClick={() => openSignIn()}
            className="hidden h-8 shrink-0 rounded-md px-2.5 text-sm font-medium text-paper-2 hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-accent sm:block"
          >
            Sign in
          </button>
        )}
        <Link
          to="/profile"
          title={`${profile.name}: your profile`}
          aria-label="Your profile"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-2 font-display text-xs font-semibold text-ink hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Avatar name={profile.name} url={profile.avatarUrl} />
        </Link>
      </div>
    </header>
  );
}
