/**
 * Fetches public npm packages as plain files. Nothing is installed and no package script ever runs:
 * the archive is checked against the registry's checksum and unpacked, and the code is only bundled.
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import semver from 'semver';
import * as tar from 'tar';

const REGISTRY = 'https://registry.npmjs.org';
const TIMEOUT_MS = 20_000;
const MAX_ARCHIVE = 12 * 1024 * 1024;
const MAX_UNPACKED = 60 * 1024 * 1024;
const MAX_FILES = 6000;
export const MAX_PACKAGES = 250;
const NAME = /^(@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*$/i;

const metadata = new Map();

/** A package that cannot be used, with a reason that is safe to show. */
export class PackageError extends Error {}

/** @returns the directory to resolve `name` from, i.e. the one that holds its node_modules. */
export async function ensurePackage(cacheDirectory, name, version) {
  if (!NAME.test(name) || !semver.valid(version)) throw new PackageError('package_name');
  const home = path.join(cacheDirectory, `${name.replace('/', '+')}@${version}`);
  if (fs.existsSync(home)) return home;

  const entry = (await readMetadata(name)).versions[version];
  if (!entry) throw new PackageError('package_missing');
  const url = new URL(entry.dist.tarball);
  if (url.origin !== REGISTRY) throw new PackageError('package_outside_registry');
  if (entry.dist.unpackedSize > MAX_UNPACKED) throw new PackageError('package_too_large');
  const archive = await download(url, MAX_ARCHIVE);
  if (!matches(archive, entry.dist)) throw new PackageError('package_checksum');

  // Unpacked next to its final place, then moved, so a half-written package is never used.
  const temporary = `${home}.${randomUUID()}`;
  const target = path.join(temporary, 'node_modules', ...name.split('/'));
  fs.mkdirSync(target, { recursive: true });
  try {
    await unpack(archive, target, MAX_UNPACKED, MAX_FILES);
    fs.renameSync(temporary, home);
  } catch (error) {
    fs.rmSync(temporary, { recursive: true, force: true });
    if (!fs.existsSync(home)) throw error;
  }
  return home;
}

/** The newest version in range, or the tagged one. Null when there is none. */
export async function findVersion(name, range) {
  if (!NAME.test(name)) return null;
  const known = await readMetadata(name);
  const tagged = known['dist-tags']?.[range];
  if (tagged) return tagged;
  if (!semver.validRange(range)) return known['dist-tags']?.latest ?? null;
  const latest = known['dist-tags']?.latest;
  if (latest && semver.satisfies(latest, range)) return latest;
  return semver.maxSatisfying(Object.keys(known.versions), range);
}

async function readMetadata(name) {
  if (!metadata.has(name)) {
    const response = await request(`${REGISTRY}/${name.replace('/', '%2f')}`, { Accept: 'application/vnd.npm.install-v1+json' });
    metadata.set(name, await response.json());
  }
  return metadata.get(name);
}

export async function download(url, maxBytes) {
  const response = await request(url);
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > maxBytes) throw new PackageError('package_too_large');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function request(url, headers = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'onward-sandbox', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) return response;
      await response.body?.cancel();
      if (response.status < 500 || attempt > 0) throw new PackageError('package_missing');
    } catch (error) {
      if (error instanceof PackageError || attempt > 0) throw error instanceof PackageError ? error : new PackageError('registry_unreachable');
    }
  }
}

/** Plain files and folders only: no links, and nothing outside the target. */
export async function unpack(archive, target, maxBytes, maxFiles, keep = () => true) {
  let size = 0;
  let files = 0;
  await pipeline(
    Readable.from(archive),
    tar.x({
      cwd: target,
      strip: 1,
      preserveOwner: false,
      noChmod: true,
      filter: (name, entry) => {
        if (!['File', 'OldFile', 'Directory'].includes(entry.type)) return false;
        if (entry.type === 'Directory') return true;
        if (!keep(name.split('/').slice(1).join('/'), entry.size)) return false;
        size += entry.size;
        files += 1;
        if (size > maxBytes || files > maxFiles) throw new PackageError('package_too_large');
        return true;
      },
    }),
  );
}

function matches(archive, dist) {
  const [algorithm, expected] = /^(sha512|sha1)-(.+)$/.exec(dist.integrity ?? '')?.slice(1) ?? [];
  if (algorithm) return createHash(algorithm).update(archive).digest('base64') === expected;
  return createHash('sha1').update(archive).digest('hex') === dist.shasum;
}
