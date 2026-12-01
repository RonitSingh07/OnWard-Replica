/** Colleagues' replies read aloud. One voice speaks at a time, anywhere on the page. */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { healthApi } from '../../api/healthApi.js';
import { sessionsApi } from '../../api/sessionsApi.js';

const AUTO_KEY = 'onward-speak-replies';

// ── whether the server has voices, and whether replies are spoken by themselves ──

let state = { available: false, auto: readAuto() };
let asked = null;
const listeners = new Set();

function update(changes) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  asked ??= healthApi.get().then((health) => update({ available: Boolean(health.voice) })).catch(() => {
    asked = null;
  });
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useVoiceSettings = () => useSyncExternalStore(subscribe, () => state);

function readAuto() {
  try {
    return localStorage.getItem(AUTO_KEY) === 'yes';
  } catch {
    return false;
  }
}

export function setAuto(auto) {
  if (auto) unlock();
  else stopSpeaking();
  update({ auto });
  try {
    localStorage.setItem(AUTO_KEY, auto ? 'yes' : 'no');
  } catch {
    // Not remembered for next time; that is all.
  }
}

// ── sound ──

let context = null;
let playing = null;

/** The conversation whose next reply answers a spoken question, and so is spoken too. */
let answering = null;
export const speakNextReply = (sessionId, who) => {
  answering = `${sessionId}:${who}`;
};

/** Browsers allow sound only after a click, so this is called from one. */
export function unlock() {
  context ??= new AudioContext();
  if (context.state === 'suspended') context.resume().catch(() => {});
}

export function stopSpeaking() {
  const current = playing;
  playing = null;
  current?.source?.stop();
  current?.ended();
}

/** @returns {Promise<void>} once it is being spoken; `ended` is called when it stops */
async function play(load, ended) {
  stopSpeaking();
  unlock();
  const mine = { source: null, ended };
  playing = mine;
  const audio = await context.decodeAudioData(await load());
  if (playing !== mine) return;
  mine.source = context.createBufferSource();
  mine.source.buffer = audio;
  mine.source.connect(context.destination);
  mine.source.onended = () => {
    if (playing === mine) stopSpeaking();
  };
  mine.source.start();
}

/** For one conversation. `active` is the message being loaded or spoken. */
export function useSpeech(sessionId, who, messages) {
  const { available, auto } = useVoiceSettings();
  const [current, setCurrent] = useState({ active: null, loading: false, failed: null, error: null });
  const enabled = available && Boolean(sessionId);

  const speakMessage = useCallback(
    async (index) => {
      setCurrent({ active: index, loading: true, failed: null, error: null });
      const ended = () => setCurrent((value) => (value.active === index ? { ...value, active: null, loading: false } : value));
      try {
        await play(() => sessionsApi.speech(sessionId, who, index), ended);
        setCurrent((value) => (value.active === index ? { ...value, loading: false } : value));
      } catch (error) {
        setCurrent({ active: null, loading: false, failed: index, error: error.status ? error.message : 'The voice could not be played.' });
      }
    },
    [sessionId, who],
  );

  const toggle = (index) => (current.active === index ? stopSpeaking() : speakMessage(index));

  // A reply that arrives while this conversation is open. Not the ones that were there already.
  const seen = useRef(messages.length);
  const last = messages.at(-1);
  useEffect(() => {
    const isNew = messages.length > seen.current;
    seen.current = messages.length;
    if (!enabled || !isNew || !last || last.author === 'student') return;
    const spokenQuestion = answering === `${sessionId}:${who}`;
    if (spokenQuestion) answering = null;
    if (auto || spokenQuestion) speakMessage(messages.length - 1);
  }, [messages.length, last, enabled, auto, speakMessage, sessionId, who]);

  useEffect(() => () => stopSpeaking(), []);

  return { available: enabled, ...current, toggle };
}
