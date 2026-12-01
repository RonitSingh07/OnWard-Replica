import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

const NOTICES = {
  done: { text: 'You are signed in.', Icon: CheckCircle2 },
  cancelled: { text: 'Sign-in was cancelled. You are still a guest.', Icon: CircleAlert },
  failed: { text: 'Sign-in did not work. Please try again.', Icon: CircleAlert },
};

/** Says how a sign-in ended (the server adds ?signin=… when it sends the browser back), then tidies the address. */
export default function SignInNotice() {
  const [notice, setNotice] = useState(() => {
    const outcome = new URLSearchParams(window.location.search).get('signin');
    return Object.hasOwn(NOTICES, outcome ?? '') ? NOTICES[outcome] : null;
  });

  useEffect(() => {
    if (!notice) return undefined;
    const url = new URL(window.location.href);
    url.searchParams.delete('signin');
    window.history.replaceState(window.history.state, '', url);
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  return (
    <div
      role="status"
      className="fixed left-1/2 top-20 z-[1000] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-2xl bg-ink px-4 py-3 font-ui text-sm text-paper-2 shadow-[0_18px_40px_-16px] shadow-ink/60"
    >
      <notice.Icon className="size-4 shrink-0 text-accent" aria-hidden />
      {notice.text}
    </div>
  );
}
