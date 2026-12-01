/**
 * A collection kept in MongoDB, with the same synchronous `get/save/filter/delete` as the JSON one:
 *
 *   load()  ──▶ copies what a request needs from MongoDB into memory (middleware does this first)
 *   get()   ──▶ reads that copy
 *   save()  ──▶ updates the copy and queues the write; flush() waits until MongoDB has it
 *
 * The `durable` middleware flushes before a reply is sent, so "saved" means MongoDB has it.
 */

import { logger } from '../lib/logger.js';

const RETRY_MS = [250, 500, 1000, 2000, 5000];

/**
 * @param {() => import('mongodb').Collection} getCollection
 * @param {{ name: string, expiresAt?: (record) => number }} options `expiresAt`: when MongoDB may remove a record
 */
export function createMongoCollection(getCollection, { name, expiresAt }) {
  const records = new Map();
  const revisions = new Map();
  const pending = new Map();
  let waiters = [];
  let draining = false;

  const revision = (id) => revisions.get(id) ?? 0;

  function change(id, operation) {
    revisions.set(id, revision(id) + 1);
    pending.set(id, operation);
    if (!draining) drain();
  }

  async function drain() {
    draining = true;
    let failures = 0;
    while (pending.size > 0) {
      const [id, operation] = pending.entries().next().value;
      try {
        await write(id, operation);
        failures = 0;
        // A newer change to the same record may have arrived meanwhile; that one still has to be written.
        if (pending.get(id) === operation) pending.delete(id);
      } catch (error) {
        if (failures % 5 === 0) logger.error('A database write failed and will be retried', { collection: name, reason: error.name });
        // To the back of the queue, so one bad record cannot hold up the others.
        if (pending.get(id) === operation) {
          pending.delete(id);
          pending.set(id, operation);
        }
        await wait(RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
        failures += 1;
      }
    }
    draining = false;
    waiters.forEach((resolve) => resolve());
    waiters = [];
  }

  function write(id, record) {
    if (record === null) return getCollection().deleteOne({ _id: id });
    const document = { _id: id, ...record, ...(expiresAt && { expireAt: new Date(expiresAt(record)) }) };
    return getCollection().replaceOne({ _id: id }, document, { upsert: true });
  }

  function remember(document) {
    const { _id, expireAt: _expireAt, ...record } = document;
    records.set(_id, record);
  }

  return {
    get(id) {
      const record = records.get(id);
      return record ? structuredClone(record) : null;
    },
    save(record) {
      const copy = structuredClone(record);
      records.set(record.id, copy);
      change(record.id, copy);
      return structuredClone(copy);
    },
    filter(matches) {
      return [...records.values()].filter(matches).map((record) => structuredClone(record));
    },
    delete(id) {
      records.delete(id);
      change(id, null);
    },

    /** Brings one record up to date, unless this server is still writing its own newer copy. */
    async load(id) {
      if (pending.has(id)) return;
      const before = revision(id);
      const document = await getCollection().findOne({ _id: String(id) });
      if (revision(id) !== before) return;
      if (document) remember(document);
      else records.delete(id);
    },
    /** Like load(), but trusts a copy that is already in memory. */
    async loadOnce(id) {
      if (!records.has(id)) await this.load(id);
    },
    /** Brings every record whose `field` equals `value` up to date. */
    async loadWhere(field, value) {
      const before = new Map(revisions);
      const documents = await getCollection().find({ [field]: String(value) }).toArray();
      for (const document of documents) {
        if (!pending.has(document._id) && revision(document._id) === (before.get(document._id) ?? 0)) remember(document);
      }
    },
    /** Brings the whole (small) collection up to date. */
    async loadAll() {
      const before = new Map(revisions);
      const documents = await getCollection().find({}).toArray();
      for (const document of documents) {
        if (!pending.has(document._id) && revision(document._id) === (before.get(document._id) ?? 0)) remember(document);
      }
      // What was removed from the database is forgotten here too.
      const stored = new Set(documents.map((document) => document._id));
      for (const id of [...records.keys()]) {
        if (!stored.has(id) && !pending.has(id) && revision(id) === (before.get(id) ?? 0)) records.delete(id);
      }
    },
    /** Resolves when every queued write is in MongoDB; rejects after `timeoutMs`. Writes keep being retried. */
    flush(timeoutMs) {
      if (pending.size === 0) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The database is not answering')), timeoutMs);
        waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
