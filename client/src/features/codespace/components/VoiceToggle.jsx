import { Volume2, VolumeX } from 'lucide-react';
import { setAuto, useVoiceSettings } from '../voice.js';

/** Speaks new replies by themselves. Only there when the server has voices. */
export default function VoiceToggle() {
  const { available, auto } = useVoiceSettings();
  if (!available) return null;
  const Icon = auto ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      onClick={() => setAuto(!auto)}
      aria-pressed={auto}
      title={auto ? 'New replies are spoken' : 'Speak new replies'}
      className={`ml-auto flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 font-ui text-xs focus-visible:outline-2 focus-visible:outline-accent ${
        auto ? 'border-accent bg-accent-soft text-ink' : 'border-line text-muted hover:border-ink-3 hover:text-ink'
      }`}
    >
      <Icon className="size-3.5" aria-hidden />
      {auto ? 'Voice on' : 'Voice off'}
    </button>
  );
}
