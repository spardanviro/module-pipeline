// Scores one arm's current checkout: its own tests, the hidden acceptance tests, and static metrics.
//   node tools/score.mjs <arm> [--version 1.1|1.2|1.3] [--label name] [--root dir]
// Writes results/<arm>-score-<label or v<version>>.json and prints a summary.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BENCH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Hidden tests live outside the benchmark tree, where the arms' agents do not look.
export const PRIVATE = 'C:/Users/Nero/bench-private';
const TEST_TIMEOUT_MS = 10 * 60_000;
const DUP_WINDOW = 6;
const CODE = /\.(m?js|cjs)$/;

function parseArgs(argv) {
  const [arm, ...rest] = argv;
  const flags = {};
  for (let index = 0; index < rest.length; index += 2) {
    flags[rest[index].replace(/^--/, '')] = rest[index + 1];
  }
  return { arm, version: flags.version || '1.1', label: flags.label || null, root: flags.root || null };
}

function listFiles(root, dir = root) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (['node_modules', '.git', '.claude', '.multiagent'].includes(entry.name)) return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(root, full) : [path.relative(root, full).replace(/\\/g, '/')];
  });
}

const isTest = (rel) => /(^|\/)(test|tests|__tests__)\//.test(rel) || /\.test\.m?js$/.test(rel);

/** node:test summary counts from spec or TAP output. */
function testCounts(output) {
  const count = (name) => {
    const match = output.match(new RegExp(`^(?:ℹ|#) ${name} (\\d+)`, 'm'));
    return match ? Number(match[1]) : null;
  };
  const failed = [...output.matchAll(/^\s*✖ (.+?)(?: \(\d[\d.]*ms\))?$/gm)].map((match) => match[1].trim());
  return { tests: count('tests'), pass: count('pass'), fail: count('fail'), failing: [...new Set(failed)].filter((name) => name !== 'failing tests:') };
}

function runOwnTests(root) {
  const result = spawnSync('npm', ['test', '--', '--test-reporter=spec'], {
    cwd: root, encoding: 'utf8', shell: true, timeout: TEST_TIMEOUT_MS,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  return { exitCode: result.status, ...testCounts(output) };
}

function runHiddenTests(root, version) {
  const dir = path.join(PRIVATE, 'hidden-tests');
  if (!fs.existsSync(dir)) {
    return { skipped: true, reason: `${dir} does not exist` };
  }
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).map((name) => path.join(dir, name));
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], {
    cwd: dir, encoding: 'utf8', timeout: TEST_TIMEOUT_MS,
    env: { ...process.env, GAME_ROOT: root, SPEC_VERSION: version },
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  return { exitCode: result.status, ...testCounts(output) };
}

/** Code lines: not blank, not a comment-only line (block comments tracked naively). */
function codeLines(text) {
  const lines = [];
  let inBlock = false;
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (inBlock) {
      if (line.includes('*/')) {
        inBlock = false;
        line = line.slice(line.indexOf('*/') + 2).trim();
      } else {
        continue;
      }
    }
    if (line.startsWith('/*')) {
      if (!line.includes('*/')) inBlock = true;
      continue;
    }
    if (!line || line.startsWith('//') || line.startsWith('*')) continue;
    lines.push(line);
  }
  return lines;
}

/** Share of code lines that belong to a 6-line window appearing more than once. */
function duplication(root, files) {
  const lines = [];
  for (const rel of files) {
    codeLines(fs.readFileSync(path.join(root, rel), 'utf8'))
      .map((line) => line.replace(/\s+/g, ' '))
      .filter((line) => !/^[{}()[\];,]*$/.test(line))
      .forEach((line, index) => lines.push({ rel, index, line }));
  }
  const windows = new Map();
  for (let start = 0; start + DUP_WINDOW <= lines.length; start += 1) {
    const slice = lines.slice(start, start + DUP_WINDOW);
    if (slice.some((entry) => entry.rel !== slice[0].rel)) continue;
    const key = crypto.createHash('sha1').update(slice.map((entry) => entry.line).join('\n')).digest('hex');
    (windows.get(key) || windows.set(key, []).get(key)).push(start);
  }
  const duplicated = new Set();
  const examples = [];
  for (const starts of windows.values()) {
    if (starts.length < 2) continue;
    starts.forEach((start) => {
      for (let offset = 0; offset < DUP_WINDOW; offset += 1) duplicated.add(start + offset);
    });
    if (examples.length < 10) {
      examples.push(starts.map((start) => `${lines[start].rel}#${lines[start].index + 1}`));
    }
  }
  return {
    lines: lines.length,
    duplicatedLines: duplicated.size,
    percent: lines.length ? Math.round((1000 * duplicated.size) / lines.length) / 10 : 0,
    examples,
  };
}

/** Relative ES module imports among source files, and the cycles (strongly connected components) they form. */
function importGraph(root, files) {
  const known = new Set(files);
  const edges = new Map(files.map((rel) => [rel, []]));
  const pattern = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const match of text.matchAll(pattern)) {
      const spec = match[1] || match[2] || match[3];
      if (!spec.startsWith('.')) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
      const resolved = [target, `${target}.js`, `${target}.mjs`, `${target}/index.js`].find((candidate) => known.has(candidate));
      if (resolved) edges.get(rel).push(resolved);
    }
  }
  // Tarjan's strongly connected components.
  let index = 0;
  const stack = [];
  const info = new Map();
  const cycles = [];
  const visit = (node) => {
    info.set(node, { index, low: index, onStack: true });
    index += 1;
    stack.push(node);
    for (const next of edges.get(node)) {
      if (!info.has(next)) {
        visit(next);
        info.get(node).low = Math.min(info.get(node).low, info.get(next).low);
      } else if (info.get(next).onStack) {
        info.get(node).low = Math.min(info.get(node).low, info.get(next).index);
      }
    }
    if (info.get(node).low === info.get(node).index) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        info.get(member).onStack = false;
        component.push(member);
      } while (member !== node);
      if (component.length > 1 || edges.get(node).includes(node)) cycles.push(component.sort());
    }
  };
  files.forEach((file) => info.has(file) || visit(file));
  return { modules: files.length, imports: [...edges.values()].reduce((sum, list) => sum + list.length, 0), cycles };
}

function sizeStats(root, files) {
  const sizes = files.map((rel) => ({ rel, lines: codeLines(fs.readFileSync(path.join(root, rel), 'utf8')).length }));
  const total = sizes.reduce((sum, file) => sum + file.lines, 0);
  const largest = [...sizes].sort((a, b) => b.lines - a.lines).slice(0, 5);
  return { files: files.length, codeLines: total, largest, over800: sizes.filter((file) => file.lines > 800).length };
}

export function score(arm, version, rootOverride) {
  const root = rootOverride || path.join(BENCH, 'arms', arm);
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim();
  const all = listFiles(root).filter((rel) => CODE.test(rel));
  const sourceFiles = all.filter((rel) => !isTest(rel));
  const testFiles = all.filter(isTest);
  return {
    arm,
    specVersion: version,
    commit: git('rev-parse', 'HEAD'),
    branch: git('branch', '--show-current'),
    uncommitted: git('status', '--porcelain').split('\n').filter(Boolean).length,
    hasHarness: fs.existsSync(path.join(root, 'src', 'testing', 'harness.js')),
    ownTests: runOwnTests(root),
    hiddenTests: runHiddenTests(root, version),
    source: { ...sizeStats(root, sourceFiles), duplication: duplication(root, sourceFiles), imports: importGraph(root, sourceFiles) },
    tests: { ...sizeStats(root, testFiles), duplication: duplication(root, testFiles) },
  };
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const { arm, version, label, root } = parseArgs(process.argv.slice(2));
  if (!arm) {
    console.error('usage: node tools/score.mjs <arm> [--version 1.1|1.2|1.3] [--label name]');
    process.exit(2);
  }
  const result = score(arm, version, root);
  const out = path.join(BENCH, 'results', `${arm}-score-${label || `v${version}`}.json`);
  fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  const t = (r) => `${r.pass ?? '?'}/${r.tests ?? '?'} passed`;
  console.log(`${arm} @ ${result.commit.slice(0, 7)} (${result.branch}, ${result.uncommitted} uncommitted), spec ${version}`);
  console.log(`  own tests:    ${t(result.ownTests)}`);
  console.log(`  hidden tests: ${t(result.hiddenTests)}${result.hiddenTests.skipped ? ' (skipped)' : result.hiddenTests.failing.length ? `; failing: ${result.hiddenTests.failing.slice(0, 8).join(' | ')}` : ''}`);
  console.log(`  source: ${result.source.files} files, ${result.source.codeLines} code lines, duplication ${result.source.duplication.percent}%, import cycles ${result.source.imports.cycles.length}`);
  console.log(`  tests:  ${result.tests.files} files, ${result.tests.codeLines} code lines, duplication ${result.tests.duplication.percent}%`);
  console.log(`  written to ${out}`);
}
