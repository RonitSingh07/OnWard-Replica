import fs from 'node:fs';
import path from 'node:path';

const DEFAULTS = {
  commit: { useAI: false, confidence: 0.5 },
  readme: { path: 'README.md', problemStatement: null, category: null, sections: { exclude: [] } },
};

/** Reads .whackiest.json. Every setting is optional. */
export function loadConfig(root) {
  const file = path.join(root, '.whackiest.json');
  if (!fs.existsSync(file)) return structuredClone(DEFAULTS);
  let user;
  try {
    user = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`.whackiest.json is not valid JSON: ${error.message}`);
  }
  return {
    commit: { ...DEFAULTS.commit, ...user.commit },
    readme: { ...DEFAULTS.readme, ...user.readme, sections: { ...DEFAULTS.readme.sections, ...user.readme?.sections } },
  };
}
