import { repo } from '../helpers.js';
import cases from './cases.js';
import { suggest } from '../../src/commit/suggest.js';

let right = 0, sure = 0, sureRight = 0;
for (const c of cases) {
  const r = repo(c.before);
  r.write(c.after);
  r.git('add', '-A');
  const s = await suggest(r.dir);
  const ok = s.type === c.want;
  right += ok;
  if (!s.ambiguous) { sure += 1; sureRight += ok; }
  console.log(`${ok ? 'ok  ' : 'MISS'} ${c.want.padEnd(11)} ${`${Math.round(s.confidence * 100)}%${s.ambiguous ? ' asks' : ''}`.padEnd(10)} ${s.message}${s.mixed ? '  [mixed]' : ''}   <- ${c.name}`);
}
console.log(`\n${right}/${cases.length} right. When it did not ask: ${sureRight}/${sure} right.`);
