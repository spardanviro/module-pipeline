// Exports anonymized copies of the three arms for blind code review.
//   node tools/blind.mjs [--label build]
// Takes each arm at the commit recorded for the phase in results/phases.json,
// copies only product code (src/, tests, index.html, package.json) into
// C:/Users/Nero/bench-private/blind/<label>/X1..X3 in a random order, rewrites words that
// reveal how the code was made into neutral ones, and keeps the mapping in
// results/blind-key-<label>.json.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARMS } from './arms.mjs';

const BENCH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE = 'C:/Users/Nero/bench-private';
const KEEP = [/^src\//, /^tests?\//, /^index\.html$/, /^package\.json$/, /\.test\.m?js$/];
const SKIP_DIRS = new Set(['node_modules', '.git', '.claude', '.multiagent', 'docs', 'work', 'tasks', 'reports']);
// Words that give away the pipeline, the orchestration or the agents, and a
// neutral word for each. A visible marker such as "[redacted]" would itself
// give the arm away, so every copy reads as ordinary code.
const NEUTRAL = [
  [/module[_ -]?pipeline/gi, 'build tooling'],
  [/(docs\/)?module[_ ]contracts?(\.md)?/gi, 'docs/design.md'],
  [/(docs\/)?module[_ ]layout(\.md)?/gi, 'docs/design.md'],
  [/task[_ ]manifest/gi, 'task list'],
  [/main architect/gi, 'lead'],
  [/interface[_ ]requests?/gi, 'design note'],
  [/\brework\b/gi, 'revision'],
  [/\brun-\d{3}(-r\d+)?\b/gi, 'an earlier revision'],
  [/\b(IR|SYS|PATCH)-\d+\b/g, 'a review note'],
  [/ultracode/gi, 'tooling'],
  [/sub-?agents?/gi, 'helpers'],
  [/workflows?/gi, 'process'],
  [/worktrees?/gi, 'checkout'],
];

function listFiles(root, dir = root) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP_DIRS.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(root, full) : [path.relative(root, full).replace(/\\/g, '/')];
  });
}

/** The arm's tree at the phase's commit, exported once to bench-private/snapshots. */
function snapshot(arm, label) {
  const phases = JSON.parse(fs.readFileSync(path.join(BENCH, 'results', 'phases.json'), 'utf8'));
  const commit = phases[arm]?.[label]?.commit;
  if (!commit) {
    throw new Error(`No commit for ${arm}/${label} in results/phases.json`);
  }
  const dir = path.join(PRIVATE, 'snapshots', `${arm}-${label}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['archive', '--format=tar', commit], { cwd: path.join(BENCH, 'arms', arm), maxBuffer: 256 * 1024 * 1024 });
  execFileSync('tar', ['-x'], { cwd: dir, input: tar });
  return dir;
}

const labelAt = process.argv.indexOf('--label');
const label = labelAt > 0 && process.argv[labelAt + 1] ? process.argv[labelAt + 1] : 'build';
// Fisher-Yates shuffle, so every order of the arms is equally likely.
const order = [...ARMS];
for (let index = order.length - 1; index > 0; index -= 1) {
  const other = crypto.randomInt(index + 1);
  [order[index], order[other]] = [order[other], order[index]];
}
const key = {};
const target = path.join(PRIVATE, 'blind', label);
fs.rmSync(target, { recursive: true, force: true });
order.forEach((arm, position) => {
  const alias = `X${position + 1}`;
  key[alias] = arm;
  const root = snapshot(arm, label);
  let rewritten = 0;
  for (const rel of listFiles(root).filter((file) => KEEP.some((pattern) => pattern.test(file)))) {
    let text = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const [pattern, word] of NEUTRAL) {
      text = text.replace(pattern, () => {
        rewritten += 1;
        return word;
      });
    }
    const out = path.join(target, alias, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, text, 'utf8');
  }
  key[`${alias}-rewritten`] = rewritten;
});
fs.writeFileSync(path.join(BENCH, 'results', `blind-key-${label}.json`), `${JSON.stringify(key, null, 2)}\n`);
console.log(`Exported to ${target}; the key is in results/blind-key-${label}.json (do not show it to reviewers).`);
