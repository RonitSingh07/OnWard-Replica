/**
 * Reads a colleague's chat message aloud, through ElevenLabs. The key stays on this server.
 * Only messages of a ticket can be spoken, so this cannot be used to read out anything else, and each one is
 * paid for once while it is remembered. Without a key the site shows no voice buttons.
 */

import { config } from '../config/env.js';
import { AppError } from '../lib/AppError.js';
import { logger } from '../lib/logger.js';

const TIMEOUT_MS = 20_000;
const MAX_CHARACTERS = 700;
const MAX_CACHE_BYTES = 12 * 1024 * 1024;
const DAY = 86_400_000;

/** Promise<Buffer> by voice and text, the oldest first. */
const spoken = new Map();
const sizes = new Map();
let usage = { day: 0, characters: 0 };

export const isVoiceEnabled = () => config.voice.apiKey.length > 0;

/** @param {{ managerMessages: object[], teammateMessages: object[] }} session @returns {Promise<Buffer>} mp3 */
export async function speak(session, who, index) {
  if (!isVoiceEnabled()) throw AppError.conflict('Voices are not set up on this server.', 'VOICE_NOT_CONFIGURED');
  const thread = who === 'manager' ? session.managerMessages : session.teammateMessages.filter((entry) => (entry.teammate ?? 'alex') === who);
  const message = thread[index];
  if (!message || message.author === 'student') throw AppError.notFound('That message does not exist.', 'MESSAGE_NOT_FOUND');
  const text = toSpeech(message.text);
  if (!text) throw AppError.notFound('That message has nothing to read aloud.', 'MESSAGE_NOT_FOUND');

  const key = `${who}\n${text}`;
  if (!spoken.has(key)) {
    const request = synthesise(config.voice.voices[who], text);
    spoken.set(key, request);
    request.then(
      (audio) => remember(key, audio.length),
      () => spoken.delete(key),
    );
  }
  return spoken.get(key);
}

function remember(key, bytes) {
  sizes.set(key, bytes);
  let total = [...sizes.values()].reduce((sum, size) => sum + size, 0);
  for (const [oldest, size] of sizes) {
    if (total <= MAX_CACHE_BYTES) return;
    sizes.delete(oldest);
    spoken.delete(oldest);
    total -= size;
  }
}

async function synthesise(voice, text) {
  const day = Math.floor(Date.now() / DAY);
  if (usage.day !== day) usage = { day, characters: 0 };
  if (usage.characters + text.length > config.voice.dailyCharacters) {
    throw AppError.conflict("Today's voice limit is used up. The text is still here.", 'VOICE_LIMIT');
  }
  // Counted first, so several at once cannot pass the limit together.
  usage.characters += text.length;
  const counted = usage;
  try {
    const response = await fetch(`${config.voice.address}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'xi-api-key': config.voice.apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: config.voice.model }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const { detail } = await response.json().catch(() => ({}));
      throw Object.assign(new Error('refused'), { status: response.status, reason: typeof detail?.status === 'string' ? detail.status.slice(0, 60) : null });
    }
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    counted.characters -= text.length;
    // Never the request: its headers hold the key.
    logger.error('A message could not be read aloud', { status: error.status ?? null, reason: error.reason ?? error.name });
    throw AppError.conflict('The voice is not available right now. The text is still here.', 'VOICE_UNAVAILABLE');
  }
}

/** What a person would say: no code blocks, no Markdown signs, and not longer than a short answer. */
export function toSpeech(text) {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^\s*(?:[-*]|#{1,6}|\d+\.)\s+/gm, '')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= MAX_CHARACTERS) return plain;
  const cut = plain.slice(0, MAX_CHARACTERS);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return end > MAX_CHARACTERS / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}.`;
}
