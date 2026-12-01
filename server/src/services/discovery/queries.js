/** The searches discovery rotates through. Nothing here names a repository. */

const TOPICS = {
  'backend-developer': ['express', 'fastify', 'koa', 'nestjs', 'nodejs', 'rest-api', 'graphql'],
  'frontend-developer': ['react', 'vite', 'nextjs', 'vue'],
};
export const LANGUAGES = { javascript: 'JavaScript', typescript: 'TypeScript' };
const STAR_BANDS = ['20..99', '100..499', '500..1999', '2000..30000'];
export const LICENSES = ['MIT', 'Apache-2.0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause'];
const ACTIVE_DAYS = 180;

/** One query per topic and star band: GitHub ignores OR between topics without an error. */
export function buildQueries({ roleId, language, now = Date.now() }) {
  const since = new Date(now - ACTIVE_DAYS * 86_400_000).toISOString().slice(0, 10);
  return TOPICS[roleId].flatMap((topic) =>
    STAR_BANDS.map((stars) => ({
      key: [roleId, language, topic, stars].join('|'),
      topic,
      stars,
      q: [
        `language:${LANGUAGES[language]}`,
        `topic:${topic}`,
        `stars:${stars}`,
        `pushed:>=${since}`,
        'size:100..30000',
        'archived:false',
        'fork:false',
        'template:false',
        ...LICENSES.map((id) => `license:${id.toLowerCase()}`),
      ].join(' '),
    })),
  );
}

/** The queries that have waited longest, each from a different topic. `lastRun` maps a query key to a time. */
export function nextQueries(queries, lastRun, count, random = Math.random) {
  const waiting = queries
    .map((query) => ({ query, at: lastRun[query.key] ?? '', tie: random() }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.tie - b.tie);
  const chosen = [];
  for (const { query } of waiting) {
    if (chosen.length === count) break;
    if (!chosen.some((entry) => entry.topic === query.topic)) chosen.push(query);
  }
  return chosen;
}
