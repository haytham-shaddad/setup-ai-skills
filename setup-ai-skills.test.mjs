import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { plan, execute, findNpx } from './setup-ai-skills.mjs';
import { readPluginInventory } from './marketplaces.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const manifest = { cliVersion: '1.8.1', groups: [
  { source: 'example/first', skills: ['one', 'two'] },
  { source: 'example/second', skills: ['three'] },
], marketplaces: [{ name: 'tools', source: 'example/plugins', plugins: ['review'] }] };
const empty = { skills: { codex: [], 'claude-code': [], amp: [] }, plugins: {
  codex: { markets: [], plugins: [] }, 'claude-code': { markets: [], plugins: [] },
} };
function installed() {
  return { skills: { codex: ['one', 'two', 'three'], 'claude-code': ['one', 'two', 'three'] }, plugins: {
    codex: { markets: [{ name: 'tools', marketplaceSource: { source: 'https://github.com/example/plugins.git' } }],
      plugins: [{ pluginId: 'review@tools', enabled: true }] },
    'claude-code': { markets: [{ name: 'tools', repo: 'example/plugins' }],
      plugins: [{ id: 'review@tools', scope: 'user', enabled: true }] },
  } };
}
const argsOf = commands => commands.map(c => [c.tool, ...c.args].join(' '));

test('rejects Windows npx on Linux before execution', () => {
  const directory = mkdtempSync(join(tmpdir(), 'npx-check-'));
  const shim = join(directory, 'npx');
  writeFileSync(shim, '#!/bin/sh\nNODE_EXE="$basedir/node.exe"\n');
  chmodSync(shim, 0o755);
  assert.throws(() => findNpx(directory, 'linux'), /Windows npx/);
});

test('requires explicit targets and rejects ambiguous or unsafe options', () => {
  for (const args of [[], ['--agent', 'claude'], ['--agent', '*'],
    ['--agent', 'codex', '--remove', '*'], ['--agent', 'codex', '--remove', '../one'],
    ['--agent', 'codex', '--remove', 'one&echo'], ['--agent', 'codex', '--unknown'],
    ['--agent', 'codex', '--skill', 'one', '--remove', 'two'],
    ['--agent', 'codex', '--update', '--remove', 'one']]) assert.throws(() => plan(args, manifest));
});

test('normal run preserves installed items and fills only missing target copies', () => {
  const state = installed();
  assert.deepEqual(plan(['--agent', 'codex', '--agent', 'claude-code'], manifest, state).commands, []);
  state.skills['claude-code'] = ['one', 'three'];
  const result = plan(['--agent', 'codex', '--agent', 'claude-code'], manifest, state);
  assert.deepEqual(argsOf(result.commands), ['npx --yes skills@1.8.1 add example/first --skill two --global --agent claude-code --yes --copy']);
});

test('skill filter excludes marketplace work, even with update', () => {
  const result = plan(['--agent', 'codex', '--skill', 'two', '--update'], manifest, installed());
  assert.equal(result.managePlugins, false);
  assert.deepEqual(argsOf(result.commands), ['npx --yes skills@1.8.1 add example/first --skill two --global --agent codex --yes --copy']);
  assert.throws(() => plan(['--agent', 'codex', '--skill', 'missing'], manifest));
});

test('default installation registers and installs only managed plugins for selected hosts', () => {
  const commands = argsOf(plan(['--agent', 'claude-code'], manifest, empty).commands);
  assert.deepEqual(commands.filter(s => s.startsWith('claude ')), [
    'claude plugin marketplace add example/plugins', 'claude plugin install review@tools --scope user',
  ]);
  assert.ok(commands.every(s => !s.startsWith('codex ')));
});

test('update refreshes catalogs before installed plugins and touches no unrelated plugins', () => {
  const state = installed();
  state.plugins.codex.plugins.push({ pluginId: 'personal@other', enabled: true });
  const commands = argsOf(plan(['--agent', 'codex', '--agent', 'claude-code', '--update'], manifest, state).commands);
  assert.deepEqual(commands.filter(s => !s.startsWith('npx ')), [
    'codex plugin marketplace upgrade tools', 'codex plugin add review@tools',
    'claude plugin marketplace update tools', 'claude plugin update review@tools --scope user',
  ]);
  assert.equal(commands.filter(s => s.startsWith('npx ')).length, 4);
});

test('update also installs missing plugins', () => {
  const commands = argsOf(plan(['--agent', 'codex', '--update'], manifest, empty).commands);
  assert.ok(commands.includes('codex plugin marketplace add example/plugins'));
  assert.equal(commands.filter(s => s === 'codex plugin add review@tools').length, 1);
});

test('disabled plugins stay disabled during update', () => {
  const state = installed();
  state.plugins.codex.plugins[0].enabled = false;
  state.plugins['claude-code'].plugins[0].enabled = false;
  const commands = argsOf(plan(['--agent', 'codex', '--agent', 'claude-code', '--update'], manifest, state).commands);
  assert.ok(!commands.some(s => s.includes('review@tools')));
});

test('conflicting sources and non-user Claude installations fail before execution', () => {
  const state = installed();
  state.plugins.codex.markets[0].marketplaceSource.source = 'https://github.com/other/repo.git';
  assert.throws(() => plan(['--agent', 'codex'], manifest, state), /source/);
  state.plugins['claude-code'].plugins[0].scope = 'project';
  assert.throws(() => plan(['--agent', 'claude-code'], manifest, state), /scope/);
});

test('Amp reports its limitation and never creates plugin or duplicate-skill commands', () => {
  const result = plan(['--agent', 'amp', '--update'], manifest, empty);
  assert.equal(result.ampWarning, true);
  assert.ok(result.commands.every(c => c.tool === 'npx' && !c.args.includes('example/plugins')));
  assert.throws(() => plan(['--agent', 'amp', '--remove', 'review@tools'], manifest), /Amp/);
});

test('named removal is separate from install, refresh, and marketplace unregister', () => {
  const result = plan(['--agent', 'claude-code', '--remove', 'retired', '--remove', 'review@tools'], manifest, installed());
  assert.deepEqual(argsOf(result.commands), [
    'npx --yes skills@1.8.1 remove retired --global --agent claude-code --yes',
    'claude plugin uninstall review@tools --scope user --keep-data',
  ]);
  assert.throws(() => plan(['--agent', 'codex', '--remove', 'other@tools'], manifest), /not managed/);
});

test('malformed inventories are rejected', () => {
  assert.throws(() => readPluginInventory('codex', () => ({})), /inventory/);
  assert.throws(() => readPluginInventory('claude-code', (tool, args) => args.includes('marketplace') ? [] : [{ id: 'review@tools' }]), /inventory/);
});

test('manifest rejects collisions, shell syntax, and mixed source ownership', () => {
  for (const groups of [
    [{ source: 'example/repo&whoami', skills: ['one'] }],
    [{ source: 'example/repo', skills: ['one', 'one'] }],
    [{ source: 'example/repo', skills: ['*'] }],
    [{ source: 'example/repo', skills: [null] }],
    [{ source: 'example/plugins', skills: ['one'] }],
  ]) assert.throws(() => plan(['--agent', 'codex'], { ...manifest, groups }));
});

test('failure stops remaining operations', () => {
  let calls = 0;
  assert.equal(execute(plan(['--agent', 'codex'], manifest, empty).commands, () => {
    calls++;
    throw new Error('simulated CLI failure');
  }), 1);
  assert.equal(calls, 1);
});

test('offline preview works without npx or provider CLIs from another directory', () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./setup-ai-skills.mjs', import.meta.url)), '--agent', 'codex', '--update', '--dry-run'], {
    cwd: process.env.TEMP ?? '/tmp', env: { ...process.env, PATH: '' }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /codex plugin marketplace upgrade/);
  assert.match(result.stdout, /\[if plugin installed and enabled\]/);
});

test('real selection separates independent skills from managed marketplace plugins', () => {
  const actual = JSON.parse(readFileSync(new URL('./skills.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  const standalone = actual.groups.flatMap(g => g.skills);
  for (const name of ['research', 'source-driven-development', 'dotnet-inspect', 'git-commit', 'impeccable']) assert.ok(standalone.includes(name));
  for (const name of ['thermo-nuclear-code-review', 'skill-review', 'poteto-mode', 'aspire']) assert.ok(!standalone.includes(name));
  assert.deepEqual(actual.marketplaces.flatMap(m => m.plugins).sort(), ['aspire', 'code-review-tools', 'pstack', 'skill-tools']);
});
