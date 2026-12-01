import { primaryProvider } from '../services/ai/llm.js';
import { storageStatus } from '../store/index.js';

/**
 * `ai` is "openai" or "gemini" when a live AI key is set, "fallback" when replies come from prepared answers.
 * `storage` is "mongodb", "files" (lost when a free host restarts) or "unavailable" (the first connection is not made yet).
 */
export function getHealth(req, res) {
  const storage = storageStatus();
  res.status(storage === 'unavailable' ? 503 : 200).json({ status: storage === 'unavailable' ? 'starting' : 'ok', ai: primaryProvider(), storage });
}
