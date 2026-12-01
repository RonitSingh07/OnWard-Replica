/** The MongoDB connection. Its address holds a password, so it is never logged. */

import { MongoClient } from 'mongodb';
import { config } from '../config/env.js';

let client = null;
let database = null;

export const usesDatabase = () => config.mongo.uri.length > 0;

export function getDatabase() {
  if (!database) throw new Error('The database is not connected');
  return database;
}

/** For tests: a stand-in for the MongoDB database. */
export function setDatabase(standIn) {
  database = standIn;
}

export async function connectDatabase() {
  client ??= new MongoClient(config.mongo.uri, {
    appName: 'onward',
    ignoreUndefined: true,
    serverSelectionTimeoutMS: 8_000,
    maxPoolSize: 10,
  });
  await client.connect();
  const connected = client.db(config.mongo.database);
  await connected.command({ ping: 1 });
  await Promise.all([
    connected.collection('sessions').createIndex({ ownerId: 1 }),
    connected.collection('sessions').createIndex({ simulationId: 1 }),
    connected.collection('oss_tickets').createIndex({ key: 1 }),
    connected.collection('repositories').createIndex({ key: 1 }),
    connected.collection('workspaces').createIndex({ ownerId: 1 }),
    connected.collection('logins').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  database = connected;
}

/** Megabytes in use. A free cluster holds 512. */
export async function databaseMegabytes() {
  const { dataSize, indexSize } = await getDatabase().stats();
  return (dataSize + indexSize) / 1024 / 1024;
}

export async function closeDatabase() {
  await client?.close();
  client = null;
  database = null;
}

export const isConnected = () => database !== null;
