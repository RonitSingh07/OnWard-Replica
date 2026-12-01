/** Wording for the open-source page. */

export const ROLE_CHOICES = [
  { id: 'frontend-developer', label: 'Frontend' },
  { id: 'backend-developer', label: 'Backend' },
];
export const LANGUAGE_CHOICES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
];

/** Why a repository was left out, in the order the checks run. */
export const REJECTIONS = {
  archived: 'Archived',
  fork: 'Fork of another project',
  template_or_mirror: 'Template or mirror',
  licence_not_allowed: 'Licence not on our list',
  other_language: 'Other language',
  inactive: 'No recent activity',
  unsuitable_theme: 'Unsuitable theme',
  tutorial_or_template: 'Tutorial, demo or starter',
  role_mismatch: 'Does not fit the role',
  no_package_json: 'No package.json',
  no_test_script: 'No real test command',
  dependency_outside_registry: 'Dependency from outside npm',
  tree_incomplete: 'Too large to read in full',
  submodules: 'Uses Git submodules',
  no_lockfile: 'No lockfile',
  too_small: 'Too few source files',
  no_test_files: 'No test files',
  needs_running_service: 'Needs a running database',
  no_licence_file: 'No licence file',
  licence_text_differs: 'Licence text does not match',
  little_recent_work: 'Little recent merged work',
  could_not_read: 'Could not be read',
  no_change_with_tests: 'No small fix that has tests',
  no_fix_proven: 'No fix could be proven in the sandbox',
};

export function searchError({ code, retryAt }) {
  if (code === 'RATE_LIMITED') {
    const time = retryAt && new Date(retryAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    return `GitHub’s request limit was reached.${time ? ` Try again after ${time}.` : ''} Anything found so far is below.`;
  }
  if (code === 'INTERRUPTED') return 'The server restarted during this search. Start it again.';
  if (code === 'TOKEN_REFUSED') return 'GitHub refused this server’s token. It needs a new one.';
  if (code === 'UNREACHABLE') return 'GitHub could not be reached. Try again in a minute.';
  return 'The search stopped early. Try again in a minute.';
}
