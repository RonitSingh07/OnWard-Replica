/**
 * Reads and validates environment variables once at startup.
 * The rest of the server imports `config` instead of touching process.env.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = path.resolve(serverRoot, '..');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5050),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  // Sign-in is offered for each provider whose id and secret are both set.
  GITHUB_CLIENT_ID: z.string().trim().default(''),
  GITHUB_CLIENT_SECRET: z.string().trim().default(''),
  GOOGLE_CLIENT_ID: z.string().trim().default(''),
  GOOGLE_CLIENT_SECRET: z.string().trim().default(''),
  // OpenAI is tried first when its key is set; Gemini next; then the prepared answers.
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_MODEL: z.string().default('gpt-5.4-mini'),
  // Lower is faster. Leave empty for a model that does not take a reasoning effort.
  OPENAI_REASONING_EFFORT: z.enum(['', 'minimal', 'low', 'medium', 'high']).default('low'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
  // Tried in order when the main model is overloaded, rate limited or slow.
  GEMINI_FALLBACK_MODELS: z.string().default('gemini-3.7-flash,gemini-3.5-flash-lite'),
  // Reads chat replies aloud (ElevenLabs). The voices are its default ones; each can be replaced by another voice id.
  ELEVENLABS_API_KEY: z.string().trim().default(''),
  ELEVENLABS_MODEL: z.string().trim().default('eleven_flash_v2_5'),
  ELEVENLABS_VOICE_MANAGER: z.string().trim().default('JBFqnCBsd6RMkjVDRZzb'),
  ELEVENLABS_VOICE_ALEX: z.string().trim().default('bIHbv24MWmeRgasZH58o'),
  ELEVENLABS_VOICE_SARAH: z.string().trim().default('EXAVITQu4vr4xnSDxMaL'),
  ELEVENLABS_VOICE_DANIEL: z.string().trim().default('onwK4e9ZLuTAKqWW03F9'),
  // Protects the credits: no more than this many characters are spoken in a day.
  VOICE_DAILY_CHARACTERS: z.coerce.number().int().min(0).default(15_000),
  ELEVENLABS_LISTEN_MODEL: z.string().trim().default('scribe_v3'),
  // Recordings written down in a day, each of at most half a minute.
  VOICE_DAILY_RECORDINGS: z.coerce.number().int().min(0).default(200),
  // Only for tests.
  ELEVENLABS_ADDRESS: z.string().default('https://api.elevenlabs.io'),
  // Students' work is kept in MongoDB when this is set, otherwise in files (which a free host wipes on restart).
  // How often this server itself looks for new open-source tickets, in hours. Off (0): checking projects needs
  // more memory and processor than a free server has, so the scheduled GitHub job does it.
  POOL_HOURS: z.coerce.number().min(0).max(168).default(0),
  MONGODB_URI: z.string().trim().default(''),
  MONGODB_DATABASE: z.string().trim().min(1).default('onward'),
  // Read-only and without any permissions: used only to search public repositories.
  GITHUB_DISCOVERY_TOKEN: z.string().trim().default(''),
  RECORD_SECRET: z.string().min(16, 'RECORD_SECRET must be at least 16 characters.').default('local-development-secret-only'),
  TEST_RUN_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(120).default(20),
  DATA_DIRECTORY: z.string().default(path.join(serverRoot, '.data')),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
}

const env = parsed.data;

export const config = Object.freeze({
  nodeEnv: env.NODE_ENV,
  port: env.PORT,
  clientOrigin: env.CLIENT_ORIGIN.replace(/\/+$/, ''),
  auth: Object.freeze({
    github: Object.freeze({ clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }),
    google: Object.freeze({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }),
  }),
  openai: Object.freeze({
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL,
    reasoningEffort: env.OPENAI_REASONING_EFFORT || null,
    enabled: env.OPENAI_API_KEY.trim().length > 0,
  }),
  gemini: Object.freeze({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    fallbackModels: env.GEMINI_FALLBACK_MODELS.split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    enabled: env.GEMINI_API_KEY.trim().length > 0,
  }),
  voice: Object.freeze({
    apiKey: env.ELEVENLABS_API_KEY,
    model: env.ELEVENLABS_MODEL,
    address: env.ELEVENLABS_ADDRESS,
    listenModel: env.ELEVENLABS_LISTEN_MODEL,
    dailyRecordings: env.VOICE_DAILY_RECORDINGS,
    dailyCharacters: env.VOICE_DAILY_CHARACTERS,
    voices: Object.freeze({
      manager: env.ELEVENLABS_VOICE_MANAGER,
      alex: env.ELEVENLABS_VOICE_ALEX,
      sarah: env.ELEVENLABS_VOICE_SARAH,
      daniel: env.ELEVENLABS_VOICE_DANIEL,
    }),
  }),
  mongo: Object.freeze({ uri: env.MONGODB_URI, database: env.MONGODB_DATABASE }),
  discovery: Object.freeze({ githubToken: env.GITHUB_DISCOVERY_TOKEN, poolHours: env.POOL_HOURS }),
  recordSecret: env.RECORD_SECRET,
  testRunTimeoutMs: env.TEST_RUN_TIMEOUT_SECONDS * 1000,
  paths: Object.freeze({
    simulations: path.join(repoRoot, 'simulations'),
    privateData: path.join(serverRoot, 'private'),
    workspaces: path.join(env.DATA_DIRECTORY, 'workspaces'),
    storage: path.join(env.DATA_DIRECTORY, 'store'),
    // Public projects and packages, fetched again whenever they are missing.
    sources: path.join(env.DATA_DIRECTORY, 'sources'),
    packages: path.join(env.DATA_DIRECTORY, 'packages'),
    prompts: path.join(serverRoot, 'src', 'prompts'),
  }),
});
