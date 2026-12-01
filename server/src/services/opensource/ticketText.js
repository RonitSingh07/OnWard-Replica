/** Writes the ticket for a checked fix. The fix is only used for hints, and never appears in the text. */

import { openSourceTicketSchema } from '../../schemas/ai.schemas.js';
import { generateStructured } from '../ai/llm.js';
import { renderPrompt } from '../ai/promptLoader.js';

const MAX_PATCH = 9000;

export async function writeTicketText({ fullName, pull, files, solutionPaths, testPaths, acceptance }) {
  const patchOf = (names) =>
    files.filter((file) => names.includes(file.filename)).map((file) => `${file.filename}\n${file.patch ?? ''}`).join('\n\n').slice(0, MAX_PATCH);
  const fix = patchOf(solutionPaths);
  const generated = await generateStructured({
    purpose: 'opensource.ticket',
    systemInstruction: 'You write clear engineering tickets. Respond only with JSON matching the schema.',
    prompt: renderPrompt('opensource-ticket', {
      project: fullName,
      request: `${pull.title}\n${(pull.body ?? '').slice(0, 2500)}`,
      files: solutionPaths.join(', '),
      checks: acceptance.slice(0, 15).map((test) => test.name).join('; '),
      tests: patchOf(testPaths),
      fix,
    }),
    schema: openSourceTicketSchema,
  });
  if (generated && !leaksFix(generated.data, fix)) return { ...generated.data, generatedBy: generated.provider };
  return plainText({ pull, solutionPaths, acceptance, files });
}

/** True when a whole line that only the fix adds appears in the text. */
export function leaksFix(text, fix) {
  const { hints, ...open } = text;
  const flat = squash(JSON.stringify([open, hints]).replaceAll('\\"', '"'));
  const before = new Set(fix.split('\n').filter((line) => /^[ -]/.test(line)).map((line) => squash(line.slice(1))));
  return fix
    .split('\n')
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => squash(line.slice(1)))
    .some((line) => line.length >= 18 && !before.has(line) && !line.startsWith('//') && !line.startsWith('*') && flat.includes(line));
}

const squash = (text) => text.replaceAll(/\s+/g, '');

/** Without AI: the facts that were measured, in fixed sentences. */
function plainText({ pull, solutionPaths, acceptance, files }) {
  const title = plainTitle(pull.title);
  const names = acceptance.slice(0, 5).map((test) => test.name.split(' > ').slice(-2).join(': ').slice(0, 220));
  const functions = [...new Set(files.filter((file) => solutionPaths.includes(file.filename)).flatMap((file) => [...(file.patch ?? '').matchAll(/^@@[^@]+@@\s*(.+)$/gm)].map((match) => match[1].trim().slice(0, 80))))].slice(0, 2);
  const lines = files.filter((file) => solutionPaths.includes(file.filename)).flatMap((file) => [...(file.patch ?? '').matchAll(/^@@ -(\d+)/gm)].map((match) => `${file.filename}, around line ${match[1]}`));
  return {
    title: title.length >= 5 ? title : 'Fix a failing behaviour',
    area: solutionPaths[0].split('/').slice(-2, -1)[0]?.slice(0, 30) || 'Core',
    summary: `The project does not behave as expected yet: ${title || 'some checks fail'}. ${acceptance.length} ${acceptance.length === 1 ? 'check fails' : 'checks fail'} on this version of the code.`,
    businessImpact: 'People who use this project get the wrong result until it is fixed.',
    acceptanceCriteria: names.map((name) => `The check “${name}” passes.`),
    reproduce: 'Run the tests and read the names of the checks that fail.',
    outOfScope: 'Anything the failing checks do not need.',
    hints: [
      `Compare the names of the failing checks with what the code in ${solutionPaths[0]} handles today.`,
      functions.length > 0 ? `Look closely at: ${functions.join(' and ')}.` : `The change belongs in ${solutionPaths.join(', ')}.`,
      'Follow one failing check through the code and note the first value that is not what the check expects.',
      `The change is in ${lines.slice(0, 4).join('; ') || solutionPaths.join(', ')}.`,
    ],
    generatedBy: 'template',
  };
}

/** A pull request title without its prefix, its ticket number and its references to other issues. */
export function plainTitle(value) {
  return (value ?? '')
    .replace(/^\w+(\([^)]*\))?!?:\s*/, '')
    .replace(/^\[?[A-Z]{2,}-\d+\]?:?\s+/, '')
    .replaceAll(/\s*\([^()]*#\d+[^()]*\)/g, '')
    .replaceAll(/\s*#\d+/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replace(/\s*\([^)]*$/, '')
    .replace(/[\s,;:]+$/, '')
    .replace(/^./, (first) => first.toUpperCase())
    .slice(0, 110);
}
