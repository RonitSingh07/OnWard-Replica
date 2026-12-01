/** Works out what kind of project this is (form) and what it is for (domain), with the evidence for each. */
export const FORMS = {
  ml: { label: 'AI/ML project' }, web: { label: 'Web application' }, api: { label: 'Backend service' }, devtool: { label: 'Developer tool' },
  mobile: { label: 'Mobile app' }, iot: { label: 'Hardware / IoT project' }, blockchain: { label: 'Blockchain project' }, game: { label: 'Game' },
};

const DOMAINS = {
  Fintech: /\b(fintech|payments?|transactions?|bank(ing)?|wallet|loans?|ledger|invoices?|upi|expense|budget|credit (score|card)|lending|invest(ment|or)|fraud|settlement|remittance|kyc|insurance)\b/gi,
  Healthcare: /\b(health(care)?|patients?|doctors?|clinic(al)?|hospital|medical|diagnos\w+|symptoms?|prescription|disease)\b/gi,
  Education: /\b(students?|teachers?|courses?|learn(ing|ers?)|school|college|quiz(zes)?|exam|classroom|edtech|curriculum|tutor)\b/gi,
  Agriculture: /\b(farm(ers?|ing)?|crops?|soil|irrigation|harvest|agri\w*|pesticide)\b/gi,
  Climate: /\b(climate|carbon|emissions?|renewable|solar|recycl\w+|sustainab\w+|waste)\b/gi,
  Commerce: /\b(e-?commerce|shop(ping)?|cart|checkout|products?|orders?|store|retail|merchant)\b/gi,
  'Civic & safety': /\b(citizens?|government|disaster|emergency|rescue|accident|safety|women'?s safety|police|civic)\b/gi,
  Accessibility: /\b(accessib\w+|blind|deaf|sign language|screen reader|dyslexi\w+|visually impaired)\b/gi,
  Mobility: /\b(rides?|drivers?|traffic|parking|transit|vehicles?|routes? planning|logistics|delivery)\b/gi,
  Community: /\b(social network|community|chat rooms?|followers?|volunteers?|donations?|ngo)\b/gi,
};

const matches = (text, re) => new Set([...text.matchAll(re)].map((m) => m[0].toLowerCase()));

export function identify(facts, { category = null, existing = '' } = {}) {
  const { has, deps, main, read } = facts;
  const dep = (...names) => names.find((n) => deps.has(n));
  const forms = {}, why = {};
  const add = (form, points, reason) => { forms[form] = (forms[form] ?? 0) + points; (why[form] ??= []).push(reason); };

  const mlLib = dep('scikit-learn', 'torch', 'tensorflow', 'keras', 'xgboost', 'lightgbm', 'transformers', 'ultralytics', 'spacy', 'sentence-transformers', 'mediapipe');
  if (mlLib) add('ml', 4, `uses ${mlLib}`);
  const trains = main.filter((f) => /\.(fit|fit_transform|predict)\(|model\.train\(|loss\.backward|from_pretrained\(/.test(read(f)));
  if (trains.length) add('ml', 3, `trains or runs a model in ${trains[0]}`);
  if (has(/\.(pkl|joblib|h5|keras|onnx|pt|pth|tflite|safetensors)$/i)) add('ml', 2, 'holds a trained model');
  if (has(/\.ipynb$/i)) add('ml', 2, 'has notebooks');

  const front = dep('react', 'vue', 'svelte', 'next', 'nuxt', '@angular/core');
  const mobile = dep('react-native', 'expo', 'flutter');
  if (mobile) add('mobile', 8, `uses ${mobile}`);
  if (has(/AndroidManifest\.xml$/) && !mobile) add('mobile', 6, 'has an Android manifest');
  if (front && !mobile) add('web', 5, `uses ${front}`);
  else if (has(/(^|\/)(public\/|templates\/|src\/|static\/|client\/|frontend\/)?index\.html$/)) add('web', 3, 'has a web page');
  if (dep('streamlit', 'gradio')) add('web', 1, 'has a demo interface');
  const server = dep('express', 'fastify', 'koa', '@nestjs/core', 'hono', 'flask', 'fastapi', 'django', 'spring-boot', 'gin');
  if (server) add('api', 3, `uses ${server}`);
  if (facts.routes.length) { add('api', 2, `defines ${facts.routes.length} route${facts.routes.length > 1 ? 's' : ''}`); if (front) add('web', 2, 'has its own API'); }

  const bins = facts.packages.flatMap((p) => Object.keys(p.bin));
  if (bins.length) add('devtool', 5, `installs the ${bins[0]} command`);
  if (has(/^action\.ya?ml$/)) add('devtool', 4, 'is a GitHub Action');
  if (has(/^\.pre-commit-hooks\.yaml$/)) add('devtool', 3, 'offers git hooks');
  if (dep('commander', 'yargs', 'click', 'typer') && !front) add('devtool', 3, 'is run from the command line');
  if (facts.packages.some((p) => p.dir === '.' && !p.private && (p.main || p.exports)) && !front && !server) add('devtool', 2, 'is a package other code can import');
  if (main.some((f) => /\[project\.scripts\]|argparse\.ArgumentParser/.test(read(f))) && !mlLib && !server && !front) add('devtool', 3, 'parses command line arguments');
  if (main.some((f) => f.endsWith('package.json') && /"contributes"/.test(read(f))) || deps.has('@types/vscode')) add('devtool', 4, 'extends an editor');

  if (has(/\.ino$/) || has(/(^|\/)platformio\.ini$/) || main.some((f) => /import RPi\.GPIO|from machine import|#include <Arduino\.h>/.test(read(f)))) add('iot', 7, 'holds device firmware');
  if (has(/\.sol$/) || dep('hardhat', 'ethers', 'web3')) add('blockchain', has(/\.sol$/) ? 7 : 4, 'uses smart contracts');
  if (dep('phaser', 'pygame') || has(/(^|\/)project\.godot$/) || has(/ProjectSettings\/ProjectVersion\.txt$/)) add('game', 8, 'uses a game engine');

  const ranked = Object.entries(forms).sort((a, b) => b[1] - a[1]);
  const wanted = category?.toLowerCase();
  const forced = wanted && Object.keys(FORMS).find((f) => f === wanted || FORMS[f].label.toLowerCase() === wanted);
  const form = forced ?? ranked[0]?.[0] ?? 'devtool';

  /* domain: the problem statement says what the project is for, so it counts most */
  const told = `${facts.problem}\n${facts.repoDescription}\n${facts.packages.map((p) => `${p.description ?? ''} ${p.keywords.join(' ')}`).join(' ')}`;
  const names = [...main, ...facts.routes.map((r) => r.route), ...main.slice(0, 400).flatMap((f) => facts.definitions(f))].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[/_\-.]/g, ' ');
  // How a README opens says far more about purpose than words found further down or in code.
  const opening = existing.slice(0, 1500);
  const domains = Object.entries(DOMAINS).map(([name, re]) => {
    const a = matches(told, re), b = matches(opening, re), c = matches(names, re);
    const repeats = Math.min(4, [...opening.matchAll(re)].length - b.size);
    return { name, score: a.size * 3 + b.size * 2 + repeats * 0.5 + Math.min(5, c.size) * 0.8, words: [...new Set([...a, ...b, ...c])].slice(0, 5) };
  }).sort((a, b) => b.score - a.score);
  if (dep('stripe', 'razorpay', 'plaid')) { const f = domains.find((d) => d.name === 'Fintech'); f.score += 4; f.words.unshift(dep('stripe', 'razorpay', 'plaid')); domains.sort((a, b) => b.score - a.score); }
  // A tool for developers may mention any of these words in its code without being about them.
  const forcedDomain = wanted && Object.keys(DOMAINS).find((d) => d.toLowerCase() === wanted);
  const floor = form === 'devtool' ? 12 : 4;
  const domain = forcedDomain ?? (domains[0].score >= floor && domains[0].score > (domains[1]?.score ?? 0) ? domains[0].name : null);
  // Further traits add their own sections: a web app with a trained model still documents the model.
  const traits = ranked.filter(([f, s]) => f !== form && s >= 4).map(([f]) => f);
  return { form, domain, traits, label: domain ? `${FORMS[form].label}, ${domain}` : FORMS[form].label, why: why[form] ?? [], domainWords: domain ? domains.find((d) => d.name === domain).words : [], ranked };
}
