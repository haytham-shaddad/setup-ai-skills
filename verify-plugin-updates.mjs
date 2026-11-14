// Native plugin-manager integration check using a disposable local marketplace.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = mkdtempSync(join(tmpdir(), 'plugin-verification-'));
const source = join(root, 'marketplace');
const plugin = join(source, 'plugins', 'sample');
const env = { ...process.env, HOME: root, USERPROFILE: root,
  CLAUDE_CONFIG_DIR: join(root, '.claude'), CODEX_HOME: join(root, '.codex'),
  XDG_CONFIG_HOME: join(root, '.config'), APPDATA: join(root, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(root, 'AppData', 'Local') };
function save(path, value) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
}
function version(value) {
  save(join(source, '.claude-plugin', 'marketplace.json'), {
    name: 'verification', owner: { name: 'Verification' },
    plugins: [{ name: 'sample', source: './plugins/sample', version: value }],
  });
  save(join(source, '.agents', 'plugins', 'marketplace.json'), {
    name: 'verification', interface: { displayName: 'Verification' },
    plugins: [{ name: 'sample', source: { source: 'local', path: './plugins/sample' },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL', products: ['CODEX'] } }],
  });
  for (const format of ['.claude-plugin', '.codex-plugin']) save(join(plugin, format, 'plugin.json'), {
    name: 'sample', version: value, description: 'Disposable verification plugin', skills: './skills/',
  });
  save(join(plugin, 'skills', 'sample', 'SKILL.md'), `---\nname: sample\ndescription: Verification only\n---\nVersion ${value}\n`);
}
function run(tool, args) {
  if ([tool, ...args].some(s => /[&|<>^%!"\r\n]/.test(s))) throw new Error('Unsafe test argument');
  const options = { env, cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 };
  const result = process.platform === 'win32'
    ? spawnSync(`${tool} ${args.map(a => `"${a}"`).join(' ')}`, { ...options, shell: true })
    : spawnSync(tool, args, options);
  assert.equal(result.status, 0, `${tool} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}
console.log(`Temporary plugin profile: ${root}`);
mkdirSync(env.CODEX_HOME, { recursive: true });
version('1.0.0');
for (const tool of ['claude', 'codex']) {
  run(tool, ['plugin', 'marketplace', 'add', source]);
  run(tool, ['plugin', tool === 'claude' ? 'install' : 'add', 'sample@verification']);
}
function installedVersion(tool) {
  const data = JSON.parse(run(tool, ['plugin', 'list', '--json']));
  return (tool === 'claude' ? data : data.installed).find(p => (p.id ?? p.pluginId) === 'sample@verification')?.version;
}
for (const tool of ['claude', 'codex']) assert.equal(installedVersion(tool), '1.0.0');
version('2.0.0');
run('claude', ['plugin', 'marketplace', 'update', 'verification']);
run('claude', ['plugin', 'update', 'sample@verification', '--scope', 'user']);
run('codex', ['plugin', 'add', 'sample@verification']);
for (const tool of ['claude', 'codex']) assert.equal(installedVersion(tool), '2.0.0', `${tool} did not update installed plugin`);
console.log('PASS: both native managers updated the installed plugin from 1.0.0 to 2.0.0.');
