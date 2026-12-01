/**
 * What a repository is made of, and how hard it and each change are. All of it is counted by code
 * from file names, sizes and package.json; no AI decides a difficulty.
 */

import { isSourceFile, isTestFile } from './screening.js';

const MAX_FILES = 6;
const MAX_LINES = 200;
const BYTES_PER_LINE = 32;
const MANAGERS = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
];
const TEST_RUNNERS = [
  ['vitest', 'Vitest'],
  ['jest', 'Jest'],
  ['mocha', 'Mocha'],
  ['ava', 'AVA'],
  ['tap', 'tap'],
  ['jasmine', 'Jasmine'],
  ['@playwright/test', 'Playwright'],
  ['cypress', 'Cypress'],
];
const SUBSYSTEMS = {
  database: ['mongoose', 'mongodb', 'pg', 'mysql', 'mysql2', '@prisma/client', 'sequelize', 'typeorm', 'knex', 'better-sqlite3', 'sqlite3'],
  auth: ['passport', 'jsonwebtoken', 'jose', 'next-auth', 'bcrypt', 'bcryptjs'],
  queue: ['bull', 'bullmq', 'amqplib', 'kafkajs', 'agenda'],
  cache: ['redis', 'ioredis', 'lru-cache', 'node-cache'],
  realtime: ['ws', 'socket.io', 'socket.io-client'],
  'external API': ['stripe', 'aws-sdk', '@aws-sdk/client-s3', 'twilio', 'openai', 'googleapis'],
};

const points = (value, [medium, hard]) => (value >= hard ? 2 : value >= medium ? 1 : 0);

export function repositoryFacts(files, pkg) {
  const paths = new Set(files.map((file) => file.path));
  const source = files.filter((file) => isSourceFile(file.path));
  const bytes = source.reduce((sum, file) => sum + (file.size ?? 0), 0);
  return {
    sourceFiles: source.length,
    // From file sizes, so it is an estimate.
    sourceLines: Math.round(bytes / BYTES_PER_LINE),
    testFiles: files.filter((file) => isTestFile(file.path)).length,
    frameworks: pkg.frameworks,
    testRunner: TEST_RUNNERS.find(([name]) => pkg.all.has(name))?.[1] ?? (/node\b.*--test/.test(pkg.testScript) ? 'node:test' : null),
    packageManager: MANAGERS.find(([name]) => paths.has(name))?.[1] ?? null,
    subsystems: Object.entries(SUBSYSTEMS)
      .filter(([, names]) => names.some((name) => pkg.all.has(name)))
      .map(([name]) => name),
    runtimeDependencies: pkg.runtimeDependencies,
    packages: Math.max(1, files.filter((file) => /(^|\/)package\.json$/.test(file.path) && !/fixtures?|examples?|test/.test(file.path)).length),
    needsEnv: [...paths].some((path) => /(^|\/)\.env\.(example|sample)$/.test(path)),
  };
}

/** How hard it is to find your way around. */
export function repositoryDifficulty(facts) {
  const score =
    points(facts.sourceFiles, [30, 151]) +
    points(facts.sourceLines, [3000, 15001]) +
    points(facts.subsystems.length, [2, 4]) +
    points(facts.runtimeDependencies, [10, 31]) +
    points(facts.packages, [2, 5]) +
    (facts.needsEnv ? 1 : 0);
  return score <= 3 ? 'easy' : score <= 7 ? 'medium' : 'hard';
}

export function layerOf(path) {
  if (/\.(jsx|tsx|vue)$/.test(path) || /(^|\/)(components?|pages?|views?|hooks?|composables?|ui)\//.test(path)) return 'ui';
  if (/(^|\/)(routes?|router|controllers?|handlers?|middlewares?|resolvers?|api)(\/|\.)/.test(path)) return 'route';
  if (/(^|\/)(models?|schemas?|db|database|repositor(y|ies)|entities|stores?|migrations?)(\/|\.)/.test(path)) return 'data';
  if (/(^|\/)(services?|usecases?|domain)(\/|\.)/.test(path)) return 'service';
  return 'core';
}

/**
 * Measures a merged change. Null when it cannot become a ticket: no source or no test change, too large,
 * a changed dependency, or files GitHub did not show in full.
 */
export function measureChange(files, roleId) {
  if (!Array.isArray(files) || files.length === 0 || files.length >= 100) return null;
  if (files.some((file) => /(^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|\.gitmodules)$/.test(file.filename))) return null;
  const source = files.filter((file) => isSourceFile(file.filename));
  const tests = files.filter((file) => isTestFile(file.filename) && file.status !== 'removed');
  if (source.length === 0 || tests.length === 0 || source.some((file) => !file.patch)) return null;

  const size = {
    files: source.length,
    lines: source.reduce((sum, file) => sum + file.additions + file.deletions, 0),
    hunks: source.reduce((sum, file) => sum + (file.patch.match(/^@@ /gm)?.length ?? 0), 0),
    layers: new Set(source.map((file) => layerOf(file.filename))).size,
    testFiles: tests.length,
  };
  if (size.files > MAX_FILES || size.lines > MAX_LINES || size.lines === 0) return null;
  const fits = (file) => (roleId === 'frontend-developer' ? ['ui', 'core'].includes(layerOf(file.filename)) : layerOf(file.filename) !== 'ui');
  const roleMatch = source.filter(fits).length / source.length;
  return roleMatch < 0.5 ? null : { ...size, roleMatch };
}

/** How hard the change is. Lines count double. The import distance is not measured yet. */
export function changeDifficulty({ files, hunks, lines, layers }) {
  const total = points(files, [2, 4]) + points(hunks, [3, 6]) + 2 * points(lines, [16, 61]) + points(layers, [2, 3]);
  return total <= 2 ? 'easy' : total <= 7 ? 'medium' : 'hard';
}

/** The level a student sees: a hard repository makes an easy change medium, never more. */
export const shownLevel = (change, repository) => (change === 'easy' && repository === 'hard' ? 'medium' : change);
