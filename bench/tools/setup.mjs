// Creates the three benchmark repositories with an identical first commit.
//   node tools/setup.mjs            creates arms/A-plugin, arms/B-single, arms/C-ultracode
// Refuses to touch an arm that already exists.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARMS } from './arms.mjs';

const BENCH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IDENTITY = { name: 'Nero', email: 'seamassparks@gmail.com' };
// Fixed author and committer dates make the three first commits byte-identical.
const START_DATE = '2026-09-30T00:00:00Z';

const FILES = {
  'docs/spec.md': fs.readFileSync(path.join(BENCH, 'spec', 'spec.md'), 'utf8'),
  'package.json': `${JSON.stringify(
    { name: 'ember-survivors', version: '0.0.0', private: true, type: 'module', scripts: { test: 'node --test' } },
    null,
    2,
  )}\n`,
  'README.md': '# Ember Survivors\n\nThe implementation spec is in docs/spec.md.\n',
  '.gitignore': 'node_modules/\n',
  '.gitattributes': '* text=auto eol=lf\n',
  // The same permissions in every arm, so no arm is slowed down by prompts the others skip.
  '.claude/settings.json': `${JSON.stringify(
    { permissions: { allow: ['Bash(node:*)', 'Bash(npm:*)', 'Bash(git:*)'] } },
    null,
    2,
  )}\n`,
};

function git(cwd, args, env = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
}

function createArm(name) {
  const root = path.join(BENCH, 'arms', name);
  if (fs.existsSync(root)) {
    throw new Error(`${root} already exists; remove it by hand to start this arm over.`);
  }
  for (const [rel, text] of Object.entries(FILES)) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
  }
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'user.name', IDENTITY.name]);
  git(root, ['config', 'user.email', IDENTITY.email]);
  git(root, ['config', 'core.autocrlf', 'false']);
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'chore: benchmark start (spec v1.1-bench)'], {
    GIT_AUTHOR_DATE: START_DATE,
    GIT_COMMITTER_DATE: START_DATE,
  });
  return { arm: name, root, startCommit: git(root, ['rev-parse', 'HEAD']) };
}

const created = ARMS.map(createArm);
const commits = new Set(created.map((arm) => arm.startCommit));
if (commits.size !== 1) {
  throw new Error(`The arms' first commits differ: ${[...commits].join(', ')}`);
}
fs.mkdirSync(path.join(BENCH, 'results'), { recursive: true });
fs.writeFileSync(path.join(BENCH, 'results', 'arms.json'), `${JSON.stringify(created, null, 2)}\n`);
console.log(JSON.stringify(created, null, 2));
