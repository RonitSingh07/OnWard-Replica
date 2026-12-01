/** `npm run check:db`: checks the MONGODB_URI in .env by writing, reading and removing one test record. */

import { randomUUID } from 'node:crypto';
import { closeDatabase, connectDatabase, getDatabase, usesDatabase } from '../src/store/database.js';

const HELP = {
  MongoServerSelectionError: 'The cluster did not answer. In Atlas, open Network Access and allow this address.',
  MongoServerError: 'The cluster refused the request. Check the database user, its password and its "Read and write" role.',
  MongoParseError: 'MONGODB_URI is not a valid address. Special characters in the password must be URL-encoded.',
};

if (!usesDatabase()) {
  console.error('MONGODB_URI is empty. Add it to server/.env first.');
  process.exit(1);
}

try {
  await connectDatabase();
  const checks = getDatabase().collection('checks');
  const _id = randomUUID();
  await checks.insertOne({ _id });
  const found = await checks.findOne({ _id });
  await checks.deleteOne({ _id });
  console.log(found ? 'MongoDB works: wrote, read and removed a test record.' : 'The test record was not found.');
  process.exitCode = found ? 0 : 1;
} catch (error) {
  // Never the message: it can contain parts of the address.
  console.error(`MongoDB check failed (${error.name}). ${HELP[error.name] ?? ''}`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
