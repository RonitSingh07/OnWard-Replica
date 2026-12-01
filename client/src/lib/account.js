/**
 * The signed-in student. The server is the source of truth (through a cookie scripts cannot read);
 * this only holds its latest answer, plus whether the sign-in dialog is open.
 */

import { useSyncExternalStore } from 'react';
import { authApi } from '../api/authApi.js';
import { forgetReturnPoint } from './lastSession.js';
import { mergeAccountHistory, setAccountUser } from './profile.js';

let state = { ready: false, providers: null, dialog: null };
const listeners = new Set();

function update(changes) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

export function useAccount() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Asks the server who is signed in. If it cannot answer, the last known student stays. */
export async function refreshAccount() {
  try {
    const { user, history, providers } = await authApi.me();
    setAccountUser(user);
    if (user) mergeAccountHistory(history);
    update({ ready: true, providers });
  } catch {
    update({ ready: true });
  }
}

/** @param {string} [returnTo] the OnWard path to come back to; the current page when left out */
export function openSignIn(returnTo) {
  update({ dialog: { returnTo: returnTo ?? currentPath() } });
}

export function closeSignIn() {
  update({ dialog: null });
}

export async function signOut() {
  await authApi.logout();
  setAccountUser(null);
  forgetReturnPoint();
  window.location.assign('/?intro=off');
}

function currentPath() {
  const params = new URLSearchParams(window.location.search);
  params.delete('signin');
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ''}`;
}
