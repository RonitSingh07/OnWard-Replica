import { Loader2 } from 'lucide-react';
import { openSignIn } from '../../lib/account.js';
import ErrorBanner from './ErrorBanner.jsx';

/** Full-page loading or error state shown while a page's data is not ready. */
export default function PageState({ error }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper px-4 font-ui">
      {error ? (
        <div className="w-full max-w-md">
          <ErrorBanner error={error} />
          {error.code === 'NOT_YOUR_SESSION' && (
            <button
              type="button"
              onClick={() => openSignIn()}
              className="mx-auto mt-4 block h-10 rounded-full bg-accent px-5 text-sm font-medium text-ink hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-ink"
            >
              Sign in
            </button>
          )}
        </div>
      ) : (
        <Loader2 className="size-6 animate-spin text-faint" aria-label="Loading" />
      )}
    </div>
  );
}
