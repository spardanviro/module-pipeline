// Token and time usage of one benchmark arm, read from Claude Code's session transcripts.
//   node tools/collect.mjs <arm> [--phase build|change1|change2] [--since ISO] [--until ISO] [--root dir]
// A phase's window comes from results/phases.json ({ "<arm>": { "<phase>": { since, until } } }).
// Writes results/<arm>-tokens[-<phase>].json and prints a summary.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BENCH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Relative prices: uncached input 1, cache write 1.25, cache read 0.1, output 5.
const WEIGHTS = { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 };
// Gaps longer than this between transcript entries count as waiting, not working.
const IDLE_GAP_MS = 120_000;

function parseArgs(argv) {
  const [arm, ...rest] = argv;
  const flags = {};
  for (let index = 0; index < rest.length; index += 2) {
    flags[rest[index].replace(/^--/, '')] = rest[index + 1];
  }
  return { arm, ...flags };
}

/** Claude Code stores a project's transcripts under ~/.claude/projects/<path with every non-alphanumeric as "-">. */
export function transcriptDir(armRoot) {
  return path.join(os.homedir(), '.claude', 'projects', armRoot.replace(/[^A-Za-z0-9]/g, '-'));
}

/**
 * The arm's own transcript folder plus those of sessions the desktop app ran in
 * worktrees under it (…-A-plugin--claude-worktrees-<name>).
 */
export function transcriptDirs(armRoot) {
  const own = transcriptDir(armRoot);
  const parent = path.dirname(own);
  const prefix = `${path.basename(own)}--claude-worktrees-`;
  const nested = fs.existsSync(parent)
    ? fs.readdirSync(parent).filter((name) => name.startsWith(prefix)).map((name) => path.join(parent, name))
    : [];
  return [own, ...nested].filter((dir) => fs.existsSync(dir));
}

function walk(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : entry.name.endsWith('.jsonl') ? [full] : [];
  });
}

const zero = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, calls: 0 });
const add = (a, b) => Object.fromEntries(Object.keys(a).map((key) => [key, a[key] + (b[key] || 0)]));
const raw = (u) => u.input + u.cacheWrite + u.cacheRead + u.output;
const weighted = (u) => Math.round(Object.entries(WEIGHTS).reduce((sum, [key, weight]) => sum + u[key] * weight, 0));

/** Usage of one transcript within the window, deduplicated by message id. */
function readTranscript(file, since, until) {
  const messages = new Map();
  const stamps = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const at = entry.timestamp;
    if (!at || (since && at < since) || (until && at > until)) continue;
    stamps.push(Date.parse(at));
    if (entry.type === 'assistant' && entry.message?.usage) {
      messages.set(entry.message.id || entry.uuid, entry.message.usage);
    }
  }
  const usage = zero();
  let firstCallCacheWrite = null;
  for (const u of messages.values()) {
    firstCallCacheWrite ??= u.cache_creation_input_tokens || 0;
    usage.input += u.input_tokens || 0;
    usage.cacheWrite += u.cache_creation_input_tokens || 0;
    usage.cacheRead += u.cache_read_input_tokens || 0;
    usage.output += u.output_tokens || 0;
    usage.calls += 1;
  }
  return { usage, stamps, firstCallCacheWrite };
}

function agentRole(file) {
  const meta = file.replace(/\.jsonl$/, '.meta.json');
  if (!fs.existsSync(meta)) return 'subagent';
  try {
    const info = JSON.parse(fs.readFileSync(meta, 'utf8'));
    return info.agentType || info.description || 'subagent';
  } catch {
    return 'subagent';
  }
}

function activeMs(stamps) {
  const sorted = [...stamps].sort((a, b) => a - b);
  let total = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    const gap = sorted[index] - sorted[index - 1];
    if (gap < IDLE_GAP_MS) total += gap;
  }
  return total;
}

export function collect(arm, { since, until, root } = {}) {
  const armRoot = root || path.join(BENCH, 'arms', arm);
  const dirs = transcriptDirs(armRoot);
  const mainFiles = dirs.flatMap((dir) =>
    fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl')).map((name) => path.join(dir, name)),
  );
  let main = zero();
  let subagents = zero();
  const byRole = {};
  const preambles = [];
  const mainStamps = [];
  const allStamps = [];
  for (const file of mainFiles) {
    const session = readTranscript(file, since, until);
    main = add(main, session.usage);
    mainStamps.push(...session.stamps);
    allStamps.push(...session.stamps);
    for (const agentFile of walk(path.join(file.replace(/\.jsonl$/, ''), 'subagents'))) {
      const agent = readTranscript(agentFile, since, until);
      if (!agent.usage.calls) continue;
      const role = agentRole(agentFile);
      subagents = add(subagents, agent.usage);
      byRole[role] = add(byRole[role] || { ...zero(), agents: 0 }, { ...agent.usage, agents: 1 });
      preambles.push({ role, firstCallCacheWrite: agent.firstCallCacheWrite });
      allStamps.push(...agent.stamps);
    }
  }
  const total = add(main, subagents);
  const summarize = (u) => ({ ...u, raw: raw(u), weighted: weighted(u) });
  const sortedStamps = [...allStamps].sort((a, b) => a - b);
  const preambleByRole = {};
  for (const { role, firstCallCacheWrite } of preambles) {
    (preambleByRole[role] ||= []).push(firstCallCacheWrite);
  }
  return {
    arm,
    transcriptDirs: dirs,
    window: { since: since || null, until: until || null },
    sessions: mainFiles.length,
    total: summarize(total),
    main: summarize(main),
    subagents: summarize(subagents),
    byRole: Object.fromEntries(Object.entries(byRole).map(([role, u]) => [role, summarize(u)])),
    // Each fresh agent's first call writes its whole start-up context to the cache.
    agentStartup: Object.fromEntries(
      Object.entries(preambleByRole).map(([role, list]) => [
        role,
        { agents: list.length, median: list.sort((a, b) => a - b)[Math.floor(list.length / 2)], max: Math.max(...list) },
      ]),
    ),
    time: {
      first: sortedStamps.length ? new Date(sortedStamps[0]).toISOString() : null,
      last: sortedStamps.length ? new Date(sortedStamps.at(-1)).toISOString() : null,
      spanMinutes: sortedStamps.length ? Math.round((sortedStamps.at(-1) - sortedStamps[0]) / 600) / 100 : 0,
      mainSessionActiveMinutes: Math.round(activeMs(mainStamps) / 600) / 100,
      // Main session and subagents together; gaps over two minutes (waiting on the user or a usage limit) are left out.
      activeMinutes: Math.round(activeMs(allStamps) / 600) / 100,
    },
  };
}

function phaseWindow(arm, phase) {
  const file = path.join(BENCH, 'results', 'phases.json');
  const phases = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const window = phases[arm]?.[phase];
  if (!window) throw new Error(`No window for ${arm}/${phase} in results/phases.json`);
  return window;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.arm) {
    console.error('usage: node tools/collect.mjs <arm> [--phase name] [--since ISO] [--until ISO]');
    process.exit(2);
  }
  const window = args.phase ? phaseWindow(args.arm, args.phase) : { since: args.since, until: args.until, root: args.root };
  const result = { phase: args.phase || null, ...collect(args.arm, window) };
  const out = path.join(BENCH, 'results', `${args.arm}-tokens${args.phase ? `-${args.phase}` : ''}.json`);
  fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  const m = (n) => `${(n / 1e6).toFixed(2)}M`;
  console.log(`${args.arm}${args.phase ? ` (${args.phase})` : ''}: sessions ${result.sessions}, calls ${result.total.calls}`);
  console.log(`  raw ${m(result.total.raw)}  weighted ${m(result.total.weighted)}  output ${m(result.total.output)}`);
  console.log(`  main raw ${m(result.main.raw)}  subagents raw ${m(result.subagents.raw)}`);
  for (const [role, u] of Object.entries(result.byRole)) {
    console.log(`  ${role}: ${u.agents} agents, raw ${m(u.raw)}, weighted ${m(u.weighted)}`);
  }
  console.log(`  span ${result.time.spanMinutes} min, main session active ${result.time.mainSessionActiveMinutes} min`);
  console.log(`  written to ${out}`);
}
