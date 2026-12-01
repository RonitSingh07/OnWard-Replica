/**
 * Automatic checks, from the cheapest to the most expensive. Each returns a machine-readable reason to
 * reject a repository, or null. They lower the risk; they do not prove that a repository is safe.
 */

import { LANGUAGES, LICENSES } from './queries.js';

const DAY = 86_400_000;
export const MERGED_WITHIN_DAYS = 548;
const MIN_SOURCE_FILES = 8;
const MIN_MERGED = 5;

const NOISE =
  /\b(awesome|boilerplates?|starters?|templates?|tutorials?|courses?|interviews?|cheat ?sheets?|examples?|demos?|learn(ing)?|bootcamp|kata|playground|portfolio|clone|homework|assignment|dotfiles)\b/i;
const UNSAFE =
  /\b(exploits?|bypass|anti-?detect(ion)?|vpn|proxy panel|crypto|wallets?|blockchain|web3|nft|defi|scrap(er|ing)|crawler|unofficial|hack(ing)?|cheats?|phishing|malware|keylogger|botnet|stealth|spam|casino|gambling|betting|porn|nsfw|adult|torrent|piracy|cracked|jailbreak|deepfake)\b/i;
const BACKEND_WORDS = /\b(api|server|backend|back-end|rest|graphql|middleware|http|database|orm|queue|auth(entication)?|microservices?|node(js)?|cli)\b/i;
const FRONTEND_WORDS = /\b(front ?end|static site|ssr|jamstack|web components?|ui|css|react|vue|svelte|preact|angular|browser|website)\b/i;
export const BACKEND_DEPENDENCIES = ['express', 'fastify', 'koa', '@nestjs/core', 'hapi', '@hapi/hapi', 'restify', 'hono', 'apollo-server', '@apollo/server', 'graphql-yoga', 'polka'];
export const FRONTEND_DEPENDENCIES = ['react', 'next', 'vue', 'nuxt', 'preact', 'svelte', 'solid-js'];
const DATA_SERVICES = ['mongoose', 'mongodb', 'pg', 'mysql', 'mysql2', 'redis', 'ioredis', '@prisma/client', 'sequelize', 'typeorm', 'knex', 'amqplib', 'kafkajs', 'bullmq'];
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb'];
const SOURCE = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|vue)$/;
const NOT_SOURCE = /(^|\/)(node_modules|dist|build|vendor|coverage|docs?|examples?|demos?|fixtures?|benchmarks?|scripts|\.github|\.storybook|website|__mocks__)\/|\.d\.ts$|\.min\.js$|\.config\.[cm]?[jt]s$|(^|\/)\.[^/]+$/;
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e|cypress)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test[^/]*\.[cm]?[jt]s$/;
const LICENSE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;
const LICENSE_TEXT = {
  MIT: /permission is hereby granted, free of charge/i,
  ISC: /permission to use, copy, modify,? and\/or distribute this software/i,
  'Apache-2.0': /apache license\s+version 2\.0/i,
  'BSD-2-Clause': /redistribution and use in source and binary forms/i,
  'BSD-3-Clause': /redistribution and use in source and binary forms/i,
};

export const isTestFile = (path) => TEST.test(path) && SOURCE.test(path);
export const isSourceFile = (path) => SOURCE.test(path) && !TEST.test(path) && !NOT_SOURCE.test(path);

/** Steps 1 and 2: only what the search result already holds. */
export function screenMetadata(repo, { roleId, language, now = Date.now() }) {
  if (repo.archived || repo.disabled) return 'archived';
  if (repo.fork) return 'fork';
  if (repo.is_template || repo.mirror_url) return 'template_or_mirror';
  if (!LICENSES.includes(repo.license?.spdx_id)) return 'licence_not_allowed';
  if (repo.language !== LANGUAGES[language]) return 'other_language';
  if (now - new Date(repo.pushed_at) > 180 * DAY) return 'inactive';
  const words = wordsOf(repo);
  const raw = [repo.name, repo.description ?? '', ...(repo.topics ?? [])].join(' ');
  if (UNSAFE.test(words) || UNSAFE.test(raw)) return 'unsuitable_theme';
  if (NOISE.test(words)) return 'tutorial_or_template';
  if (roleId === 'backend-developer' && !BACKEND_WORDS.test(words)) return 'role_mismatch';
  return null;
}

/** Step 3: package.json. @returns {{ reason: string } | { package: object }} */
export function screenPackage(text, roleId, repo = {}) {
  let parsed;
  try {
    parsed = JSON.parse(text ?? '');
  } catch {
    return { reason: 'no_package_json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { reason: 'no_package_json' };
  const test = parsed.scripts?.test;
  if (typeof test !== 'string' || !test.trim() || /no test specified|^\s*(echo|exit|true)\b/i.test(test)) return { reason: 'no_test_script' };

  const groups = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].map((name) => record(parsed[name]));
  // Anything that is not from the package registry could be changed after these checks.
  const outside = groups.slice(0, 2).some((group) =>
    Object.values(group).some((range) => typeof range !== 'string' || /^(git|github:|gitlab:|bitbucket:|https?:|ssh:)|^[\w-]+\/[\w.-]+(#|$)/i.test(range)),
  );
  if (outside) return { reason: 'dependency_outside_registry' };

  const all = new Set(groups.flatMap((group) => Object.keys(group)));
  const runtime = new Set([...Object.keys(groups[0]), ...Object.keys(groups[2])]);
  const frontend = FRONTEND_DEPENDENCIES.filter((name) => all.has(name));
  const backend = BACKEND_DEPENDENCIES.filter((name) => all.has(name));
  if (roleId === 'frontend-developer' && frontend.length === 0) return { reason: 'role_mismatch' };
  if (roleId === 'backend-developer' && backend.length === 0 && (frontend.some((name) => runtime.has(name)) || FRONTEND_WORDS.test(wordsOf(repo)))) return { reason: 'role_mismatch' };
  return {
    package: {
      all,
      runtimeDependencies: Object.keys(groups[0]).length,
      frameworks: roleId === 'frontend-developer' ? frontend : backend,
      dataServices: DATA_SERVICES.filter((name) => all.has(name)),
      testScript: test,
    },
  };
}

/** Step 4: the file tree at the pinned commit. @returns {{ reason: string } | { files: object[], licensePath: string }} */
export function screenTree(tree, pkg) {
  if (!tree || tree.truncated) return { reason: 'tree_incomplete' };
  if (tree.tree.some((entry) => entry.type === 'commit')) return { reason: 'submodules' };
  const files = tree.tree.filter((entry) => entry.type === 'blob');
  const paths = new Set(files.map((entry) => entry.path));
  if (!LOCKFILES.some((name) => paths.has(name))) return { reason: 'no_lockfile' };
  if (files.filter((entry) => isSourceFile(entry.path)).length < MIN_SOURCE_FILES) return { reason: 'too_small' };
  if (!files.some((entry) => isTestFile(entry.path))) return { reason: 'no_test_files' };
  const compose = [...paths].some((path) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(path));
  if (compose && pkg.dataServices.length > 0) return { reason: 'needs_running_service' };
  const licensePath = [...paths].find((path) => LICENSE_FILE.test(path));
  if (!licensePath) return { reason: 'no_licence_file' };
  return { files, licensePath };
}

/** GitHub's licence label must agree with the licence text at the pinned commit. */
export const licenseTextMatches = (spdxId, text) => Boolean(LICENSE_TEXT[spdxId]?.test((text ?? '').replaceAll(/\s+/g, ' ')));

const SKIPPED_TITLE =
  /^\W*(docs?|chore|ci|build|release|style|refactor|revert|deps?|types?|perf|test)\b|\b(bump|changelog|readme|typos?|release|lint|prettier|eslint|translations?|i18n|upgrade|update dependenc|migrate|rename)\b|^v?\d+\.\d+/i;

/** Step 5: recent pull requests merged by people. @returns {{ reason: string } | { pulls: object[] }} */
export function screenPullRequests(pulls, now = Date.now()) {
  const merged = (pulls ?? []).filter(
    (pull) =>
      pull.merged_at &&
      now - new Date(pull.merged_at) <= MERGED_WITHIN_DAYS * DAY &&
      pull.user?.type !== 'Bot' &&
      !/\[bot\]$|^(renovate|dependabot)/i.test(pull.user?.login ?? ''),
  );
  if (merged.length < MIN_MERGED) return { reason: 'little_recent_work' };
  return { pulls: merged.filter((pull) => !SKIPPED_TITLE.test(pull.title ?? '')) };
}

const wordsOf = (repo) => [repo.name ?? '', repo.description ?? '', ...(repo.topics ?? [])].join(' ').replaceAll(/[_-]/g, ' ');

const record = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
