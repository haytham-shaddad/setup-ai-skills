// Opt-in network verification. All skill writes go to a temporary home.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = mkdtempSync(join(tmpdir(), 'skills verification '));
const env = { ...process.env, HOME: root, USERPROFILE: root,
  PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ''}`,
  XDG_CONFIG_HOME: join(root, '.config'), CLAUDE_CONFIG_DIR: join(root, '.claude'),
  CODEX_HOME: join(root, '.codex'), npm_config_cache: join(root, 'npm-cache'),
  APPDATA: join(root, 'AppData', 'Roaming'), LOCALAPPDATA: join(root, 'AppData', 'Local'),
};
const installer = fileURLToPath(new URL('./setup-ai-skills.mjs', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('./skills.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const names = manifest.groups.flatMap(group => group.skills);
const includePlugins = process.argv.includes('--plugins');
// Skills CLI 1.8.1 installs both Amp and Codex in the canonical directory.
const dirs = ['.agents/skills', '.claude/skills'];
const sentinels = ['AGENTS.md', 'CLAUDE.md', '.agents/skills/personal-skill/SKILL.md', '.claude/skills/personal-skill/SKILL.md'];
console.log(`Temporary home: ${root}`);
mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
mkdirSync(env.CODEX_HOME, { recursive: true });
writeFileSync(join(env.CLAUDE_CONFIG_DIR, 'settings.json'), '{}\n');
writeFileSync(join(env.CODEX_HOME, 'config.toml'), '# Isolated verification\n');
for (const file of sentinels) {
  const path = join(root, file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, 'sentinel: do not modify\n');
}
function run(args) {
  const result = spawnSync(process.execPath, [installer, '--agent', 'codex', '--agent', 'claude-code', '--agent', 'amp', ...args], { env, cwd: root, encoding: 'utf8' });
  if (result.status !== 0) console.error(result.stdout, result.stderr);
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
}
const selection = includePlugins ? [] : names.flatMap(n => ['--skill', n]);
run(selection);
for (const dir of dirs) for (const name of names) {
  assert.ok(existsSync(join(root, dir, name, 'SKILL.md')), `${dir}/${name} missing`);
}
console.log(`Installed ${names.length} selected skills for all three targets.`);
const refreshed = 'source-driven-development';
for (const dir of dirs) writeFileSync(join(root, dir, refreshed, 'SKILL.md'), 'stale copy\n');
run(['--skill', refreshed]);
for (const dir of dirs) assert.equal(readFileSync(join(root, dir, refreshed, 'SKILL.md'), 'utf8'), 'stale copy\n');
run(['--update', ...selection]);
for (const dir of dirs) assert.match(readFileSync(join(root, dir, refreshed, 'SKILL.md'), 'utf8'), /name:/);
run(['--remove', refreshed]);
for (const dir of dirs) {
  assert.ok(!existsSync(join(root, dir, refreshed)));
  assert.ok(existsSync(join(root, dir, 'research', 'SKILL.md')));
}
for (const file of sentinels) assert.equal(readFileSync(join(root, file), 'utf8'), 'sentinel: do not modify\n');
if (!includePlugins) {
  assert.equal(readFileSync(join(env.CLAUDE_CONFIG_DIR, 'settings.json'), 'utf8'), '{}\n');
  assert.equal(readFileSync(join(env.CODEX_HOME, 'config.toml'), 'utf8'), '# Isolated verification\n');
} else {
  const claudePlugins = JSON.parse(readFileSync(join(env.CLAUDE_CONFIG_DIR, 'plugins', 'installed_plugins.json'), 'utf8')).plugins;
  const codexConfig = readFileSync(join(env.CODEX_HOME, 'config.toml'), 'utf8');
  for (const market of manifest.marketplaces) for (const plugin of market.plugins) {
    assert.ok(claudePlugins[`${plugin}@${market.name}`], `Claude plugin missing: ${plugin}`);
    assert.ok(codexConfig.includes(`${plugin}@${market.name}`), `Codex plugin missing: ${plugin}`);
  }
}
console.log('PASS: installation, default preservation, explicit update, selective removal, and protected files.');
console.log('Temporary files retained for inspection.');
