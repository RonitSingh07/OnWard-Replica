/**
 * `npm run pool`: looks for new open-source tickets now, with more time than the server takes.
 * Meant for a computer that is not serving students, such as a scheduled GitHub job.
 */

import { refillPool } from '../src/services/discovery/pool.service.js';
import { closeDatabase, connectDatabase, usesDatabase } from '../src/store/database.js';

try {
  if (usesDatabase()) await connectDatabase();
  const result = await refillPool({ searches: 4, limits: { budgetMs: 5 * 60_000, queries: 6, inspected: 200, deep: 60, kept: 4, tickets: 5 } });
  console.log(`Added ${result.added}. Searched: ${result.searched.join(', ') || 'nothing'}.${result.stopped ? ` Stopped: ${result.stopped}.` : ''}`);
} catch (error) {
  // Never the message: it can contain parts of the database address.
  console.error(`The pool could not be refilled (${error.name}).`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
process.exit();
