/**
 * Runs the real API against a stand-in for MongoDB that keeps its documents in one JSON file, so a test can
 * kill the server, wipe its disk and start it again. A file named "down" next to it makes the database fail.
 */

import fs from 'node:fs';
import path from 'node:path';

const databaseFile = process.env.FAKE_DATABASE;
const read = () => JSON.parse(fs.readFileSync(databaseFile, 'utf8'));

async function query(work) {
  // The real driver is never instant, so order-of-arrival mistakes show up here too.
  await new Promise((resolve) => setTimeout(resolve, 3));
  if (fs.existsSync(path.join(path.dirname(databaseFile), 'down'))) throw new Error('database is down');
  const data = read();
  const result = work(data);
  fs.writeFileSync(databaseFile, JSON.stringify(data));
  return result;
}

const { setDatabase } = await import('../../src/store/database.js');
setDatabase({
  collection: (name) => ({
    findOne: ({ _id }) => query((data) => data[name]?.[_id] ?? null),
    find: (filter) => ({
      toArray: () =>
        query((data) =>
          Object.values(data[name] ?? {}).filter((entry) => Object.entries(filter).every(([key, value]) => entry[key] === value)),
        ),
    }),
    replaceOne: ({ _id }, document) => query((data) => void ((data[name] ??= {})[_id] = document)),
    deleteOne: ({ _id }) => query((data) => void delete data[name]?.[_id]),
  }),
});

const { createApp } = await import('../../src/app.js');
const server = createApp().listen(0, () => process.send({ port: server.address().port }));
