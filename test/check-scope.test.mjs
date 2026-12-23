import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PLUGIN_ROOT, cli, git, makeAgentWorktree, makeProject, write } from './helpers.mjs';

function setup() {
  const { root, manifest } = makeProject();
  cli(root, 'prepare', manifest);
  return { root, worktree: makeAgentWorktree(root, 'scope') };
}

test('check-scope needs a claimed agent worktree', () => {
  const { root, worktree } = setup();
  assert.match(cli(root, 'check-scope').json.error, /isolated git worktree/);
  assert.match(cli(worktree, 'check-scope').json.error, /not claimed yet/);
});

test('check-scope lists what the merge would reject, committed or not, until it is undone', () => {
  const { worktree } = setup();
  const claim = cli(worktree, 'claim', '--run', 'run-001', '--task', 'player').json;
  assert.match(claim.scopeCheck, /pipeline\.mjs" check-scope$/);

  write(worktree, 'src/player/a.gd', 'x\n');
  assert.deepEqual(cli(worktree, 'check-scope'), { code: 0, json: { ok: true, task: 'player', inScope: 1 } });

  write(worktree, 'src/enemy/stray.gd', 'x\n');
  git(worktree, 'add', 'src/enemy/stray.gd');
  git(worktree, 'commit', '-q', '-m', 'stray');
  write(worktree, 'notes.txt', 'x\n');
  const { code, json } = cli(worktree, 'check-scope');
  assert.notEqual(code, 0);
  assert.deepEqual([...json.violations].sort(), ['notes.txt', 'src/enemy/stray.gd']);
  assert.match(json.error, /work\/modules\/player\/interface_request\.md/);

  git(worktree, 'rm', '-q', '-f', 'src/enemy/stray.gd');
  fs.rmSync(path.join(worktree, 'notes.txt'));
  assert.equal(cli(worktree, 'check-scope').json.ok, true);
});

test('the plugin installs no hooks, and every writer is told to check its scope', () => {
  assert.equal(fs.existsSync(path.join(PLUGIN_ROOT, 'hooks')), false);
  for (const agent of ['module-implementer', 'integrator', 'patcher']) {
    assert.match(fs.readFileSync(path.join(PLUGIN_ROOT, 'agents', `${agent}.md`), 'utf8'), /`scopeCheck`/);
  }
});
