import { Check, Loader2, Mic, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { sessionsApi } from '../../../api/sessionsApi.js';
import { stopSpeaking, unlock, useVoiceSettings } from '../voice.js';

const MAX_SECONDS = 30;
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
const BUTTON = 'grid size-8 shrink-0 place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-accent';

/** Click, speak, click again: what was said is sent as a message. Only there when the server and browser can do it. */
export default function Microphone({ sessionId, disabled, onSaid }) {
  const { available } = useVoiceSettings();
  // ready ─▶ asking ─▶ recording ─▶ writing
  const [phase, setPhase] = useState('ready');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState(null);
  const recorder = useRef(null);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stop(false);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'recording') return undefined;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'recording' && seconds >= MAX_SECONDS) stop(true);
  }, [phase, seconds]);

  async function start() {
    setError(null);
    stopSpeaking();
    unlock();
    setPhase('asking');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (micError) {
      setPhase('ready');
      setError(micError.name === 'NotFoundError' ? 'No microphone was found.' : 'Allow the microphone in your browser to speak.');
      return;
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (gone.current) return release();
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const recording = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
    const parts = [];
    const mine = { recording, keep: false };
    recording.ondataavailable = (event) => event.data.size > 0 && parts.push(event.data);
    recording.onstop = () => {
      release();
      if (mine.keep && !gone.current) write(new Blob(parts, { type: recording.mimeType || mimeType }));
    };
    recorder.current = mine;
    recording.start();
    setSeconds(0);
    setPhase('recording');
  }

  function stop(keep) {
    const mine = recorder.current;
    recorder.current = null;
    if (!mine || mine.recording.state === 'inactive') return;
    mine.keep = keep;
    mine.recording.stop();
    if (!gone.current) setPhase(keep ? 'writing' : 'ready');
  }

  async function write(recording) {
    try {
      const { text } = await sessionsApi.writeDown(sessionId, recording);
      if (!gone.current) onSaid(text);
    } catch (writeError) {
      setError(writeError.message);
    } finally {
      setPhase('ready');
    }
  }

  if (!available || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return null;

  if (phase === 'recording') {
    return (
      <span className="flex shrink-0 items-center gap-1 font-ui text-xs text-bad">
        <span className="flex items-center gap-1.5 px-1 tabular-nums" role="status" aria-label="Listening">
          <span className="size-2 animate-pulse rounded-full bg-bad" aria-hidden />
          0:{String(seconds).padStart(2, '0')}
        </span>
        <button type="button" onClick={() => stop(false)} aria-label="Cancel the recording" className={`${BUTTON} text-muted hover:bg-paper-3 hover:text-ink`}>
          <X className="size-4" aria-hidden />
        </button>
        <button type="button" onClick={() => stop(true)} aria-label="Send what I said" className={`${BUTTON} bg-bad-soft text-bad`}>
          <Check className="size-4" aria-hidden />
        </button>
      </span>
    );
  }
  return (
    <>
      {error && (
        <span role="alert" className="max-w-[11rem] self-center font-ui text-[11px] leading-tight text-bad">
          {error}
        </span>
      )}
      <button
        type="button"
        onClick={start}
        disabled={disabled || phase !== 'ready'}
        aria-label={phase === 'writing' ? 'Writing down what you said' : 'Speak your message'}
        title="Speak your message"
        className={`${BUTTON} text-muted hover:bg-paper-3 hover:text-ink disabled:text-faint`}
      >
        {phase === 'ready' ? <Mic className="size-4" aria-hidden /> : <Loader2 className="size-4 animate-spin" aria-hidden />}
      </button>
    </>
  );
}
