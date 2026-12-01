/**
 * One small client for every provider with an OpenAI-style chat endpoint. Nothing here is required: callers
 * treat null as "no AI" and use their own deterministic result.
 */
const PROVIDERS = [
  { name: 'custom', key: 'WHACK_AI_KEY', url: () => process.env.WHACK_AI_URL, model: () => process.env.WHACK_AI_MODEL },
  { name: 'gemini', key: 'GEMINI_API_KEY', url: () => 'https://generativelanguage.googleapis.com/v1beta/openai', model: () => process.env.GEMINI_MODEL || 'gemini-3.8-flash' },
  { name: 'openai', key: 'OPENAI_API_KEY', url: () => 'https://api.openai.com/v1', model: () => process.env.OPENAI_MODEL || 'gpt-5.4-mini' },
];

export function aiProvider() {
  for (const p of PROVIDERS) {
    // A local model (such as Ollama) needs an address but no key.
    const usable = p.name === 'custom' ? p.url() && p.model() : process.env[p.key];
    if (usable) return { name: p.name, key: process.env[p.key] || 'none', url: p.url().replace(/\/$/, ''), model: p.model() };
  }
  return null;
}

/** Asks for JSON and returns it parsed, or null on any failure. Never throws. */
export async function askJSON(system, user, { timeout = 20000, onError = () => {} } = {}) {
  const provider = aiProvider();
  if (!provider) return null;
  try {
    const response = await fetch(`${provider.url}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.key}` },
      body: JSON.stringify({
        model: provider.model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw new Error(`${provider.name} answered ${response.status}`);
    const text = (await response.json()).choices?.[0]?.message?.content ?? '';
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch (error) {
    onError(error.message);
    return null;
  }
}

const SECRET_PATTERNS = [
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^\s:@/]+:[^\s@]+@[^\s"']+/g,
  /((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*)["'][^"'\s]{8,}["']/gi,
];

/** Takes credentials out of text before it leaves the machine. */
export function redact(text) {
  return SECRET_PATTERNS.reduce(
    (out, re) => out.replace(re, (all, lead) => (typeof lead === 'string' && /[:=]\s*$/.test(lead) ? `${lead}"[redacted]"` : '[redacted]')),
    text,
  );
}
