import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { authApi } from '../../api/authApi.js';
import { closeSignIn, refreshAccount, useAccount } from '../../lib/account.js';
import { GitHubIcon, GoogleIcon } from './ProviderIcons.jsx';

const OPTIONS = [
  { id: 'github', label: 'Continue with GitHub', Icon: GitHubIcon, className: 'bg-ink text-paper-2 hover:bg-ink-2' },
  {
    id: 'google',
    label: 'Continue with Google',
    Icon: GoogleIcon,
    className: 'border border-line bg-white text-ink hover:bg-paper',
  },
];

/** The choice of sign-in, in a native <dialog> so focus and Escape work for free. Opened with openSignIn(). */
export default function SignInDialog() {
  const { dialog: request, providers, ready } = useAccount();
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (request && !dialog.open) {
      dialog.showModal();
      if (!providers) refreshAccount();
    }
    if (!request && dialog.open) dialog.close();
  }, [request, providers]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="signin-title"
      onClose={closeSignIn}
      onClick={(event) => event.target === ref.current && closeSignIn()}
      className="m-auto w-[min(400px,calc(100vw-32px))] rounded-2xl bg-paper-2 p-0 font-ui text-ink shadow-[0_24px_60px_-20px] shadow-ink/50 backdrop:bg-ink/40"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="signin-title" className="font-display text-2xl font-semibold">
            Sign in to OnWard
          </h2>
          <button
            type="button"
            onClick={closeSignIn}
            aria-label="Close"
            className="-mr-2 -mt-1 grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X className="size-4.5" aria-hidden />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">Keep your tickets, scores and records with your account.</p>

        <div className="mt-5 flex flex-col gap-2.5">
          {OPTIONS.map(({ id, label, Icon, className }) => {
            const available = providers?.[id];
            const shape = `flex h-12 w-full items-center justify-center gap-3 rounded-xl text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`;
            return available ? (
              <a key={id} href={authApi.startUrl(id, request?.returnTo ?? '/')} className={shape}>
                <Icon className="size-5" /> {label}
              </a>
            ) : (
              <div key={id}>
                <button type="button" disabled className={`${shape} cursor-not-allowed opacity-45`}>
                  <Icon className="size-5" /> {label}
                </button>
                {ready && (
                  <p className="mt-1 text-center text-xs text-muted">
                    {providers ? 'Not set up on this server yet' : 'Cannot reach the server right now'}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={closeSignIn}
          className="mt-3 h-10 w-full rounded-xl text-sm text-muted hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          Continue as guest
        </button>
        <p className="mt-3 text-center text-xs text-muted">
          OnWard receives only your public name and picture, never your password.
        </p>
      </div>
    </dialog>
  );
}
