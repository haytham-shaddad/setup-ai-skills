import { readFileSync, accessSync, existsSync, constants } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { delimiter, join } from 'node:path';
import { homedir } from 'node:os';
import { validateMarketplaces, readPluginInventory, pluginCommands } from './marketplaces.mjs';

const help = `Usage: node setup-ai-skills.mjs --agent <codex|claude-code|amp> [options]
Repeat --agent to select targets. Default: install missing managed items.
  --update         Refresh managed items and install missing ones.
  --skill <name>   Select standalone skills only (repeatable).
  --remove <name>  Remove a standalone skill or managed plugin@marketplace.
  --dry-run        Print conditional commands offline, without executing them.
  --help           Show this help.
Plugins use native Claude/Codex managers; standalone skills use npx skills.
Amp receives standalone skills only. No setup workflows are executed.`;
const skillName = /^[a-z0-9][a-z0-9_-]*$/;

export function plan(argv, manifest, inventory) {
  const { values } = parseArgs({ args: argv, options: {
    agent: { type: 'string', multiple: true },
    skill: { type: 'string', multiple: true },
    remove: { type: 'string', multiple: true },
    update: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    help: { type: 'boolean' },
  } });
  if (values.help) return { help: true, commands: [] };
  const agents = [...new Set(values.agent ?? [])];
  if (!agents.length || agents.some(a => !['codex', 'claude-code', 'amp'].includes(a))) {
    throw new Error('Select --agent codex, --agent claude-code, or --agent amp.');
  }
  if (values.remove && (values.skill || values.update)) throw new Error('--remove cannot be combined with --skill or --update.');
  const names = [...new Set(values.skill ?? [])];
  const remove = [...new Set(values.remove ?? [])];
  if (names.some(n => !skillName.test(n)) || remove.some(n => !/^[a-z0-9][a-z0-9_-]*(?:@[a-z0-9][a-z0-9-]*)?$/.test(n))) {
    throw new Error('Use exact names or plugin@marketplace, without paths, flags, or wildcards.');
  }
  if (!/^\d+\.\d+\.\d+$/.test(manifest.cliVersion)) throw new Error('Pin cliVersion to an exact release in skills.json.');
  const markets = manifest.marketplaces ?? [];
  if (!Array.isArray(markets)) throw new Error('marketplaces must be an array.');
  validateMarketplaces(markets);
  const known = new Set();
  if (!Array.isArray(manifest.groups) || !manifest.groups.length) throw new Error('skills.json must contain groups.');
  for (const group of manifest.groups) {
    if (!/^(?:[a-zA-Z0-9][\w-]*\/[\w.-]+|https:\/\/github\.com\/[\w-]+\/[\w.-]+\/tree\/[\w./-]+)$/.test(group.source)) {
      throw new Error(`Unsupported source: ${group.source}`);
    }
    if (markets.some(m => m.source === group.source)) throw new Error(`Source is both standalone and marketplace-managed: ${group.source}`);
    if (!Array.isArray(group.skills) || !group.skills.length) throw new Error(`No skills for ${group.source}.`);
    for (const name of group.skills) {
      if (typeof name !== 'string' || !skillName.test(name) || known.has(name)) throw new Error(`Invalid or duplicate skill: ${name}`);
      known.add(name);
    }
  }
  for (const name of names) if (!known.has(name)) throw new Error(`Skill is not in skills.json: ${name}`);
  const pluginRemoval = remove.filter(n => n.includes('@'));
  if (pluginRemoval.length && agents.includes('amp')) throw new Error('Amp cannot remove Claude/Codex marketplace plugins. Select those hosts explicitly.');
  const managePlugins = pluginRemoval.length > 0 || (!remove.length && !names.length);
  const prefix = ['--yes', `skills@${manifest.cliVersion}`];
  const commands = [];
  if (remove.length) {
    const skills = remove.filter(n => !n.includes('@'));
    if (skills.length) commands.push({ tool: 'npx', args: [...prefix, 'remove', ...skills, '--global', '--agent', ...agents, '--yes'] });
  } else {
    for (const agent of agents) for (const group of manifest.groups) {
      const selected = group.skills.filter(n => (!names.length || names.includes(n)) &&
        (values.update || !inventory?.skills[agent]?.includes(n)));
      if (selected.length) commands.push({ tool: 'npx', args: [...prefix, 'add', group.source, '--skill', ...selected,
        '--global', '--agent', agent, '--yes', '--copy'],
        condition: !inventory && !values.update ? 'only names missing from this target' : undefined });
    }
  }
  if (managePlugins) commands.push(...pluginCommands(agents, markets, values.update, inventory?.plugins, pluginRemoval));
  return { agents, commands, managePlugins, dryRun: values['dry-run'], ampWarning: managePlugins && agents.includes('amp') };
}

export function findNpx(searchPath = process.env.PATH ?? '', platform = process.platform) {
  if (platform === 'win32') return 'npx.cmd';
  for (const directory of searchPath.split(delimiter)) {
    const candidate = join(directory, 'npx');
    try { accessSync(candidate, constants.X_OK); } catch { continue; }
    if (readFileSync(candidate, 'utf8').includes('node.exe')) {
      throw new Error('Windows npx was found in a Linux/macOS PATH. Put native Node.js and npx first in PATH before installing.');
    }
    return candidate;
  }
  throw new Error('npx was not found. Install Node.js with npm for this operating system.');
}

export function invoke(tool, args, json = false) {
  // Native Windows shims need cmd.exe. Only validated, whitespace-free tokens
  // reach this boundary; reject shell syntax even for future callers.
  if (!['npx', 'claude', 'codex'].includes(tool) || args.some(a => !/^[a-zA-Z0-9_./:@-]+$/.test(a))) {
    throw new Error('Unsafe command argument.');
  }
  const executable = tool === 'npx' ? findNpx() : tool;
  const options = { stdio: json ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024, env: { ...process.env, DISABLE_TELEMETRY: '1' } };
  const result = process.platform === 'win32'
    ? spawnSync(`${executable} ${args.join(' ')}`, { ...options, shell: true })
    : spawnSync(executable, args, options);
  if (result.error || result.signal || result.status !== 0) {
    throw new Error(`${tool}: ${result.error?.message ?? result.signal ?? `exit ${result.status}`} ${result.stderr ?? ''}`.trim());
  }
  if (json) {
    try { return JSON.parse(result.stdout); }
    catch { throw new Error(`${tool}: invalid inventory JSON; no mutations planned.`); }
  }
}

export function execute(commands, run = invoke) {
  try {
    for (const { tool, args } of commands) run(tool, args);
    return 0;
  } catch (error) {
    console.error(`${error.message} Stopped; earlier commands may have completed.`);
    return 1;
  }
}

function inventoryFor(selection, manifest) {
  const result = { skills: {}, plugins: {} };
  for (const agent of selection.agents) {
    const root = agent === 'claude-code' ? join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills')
      : join(homedir(), '.agents', 'skills');
    result.skills[agent] = manifest.groups.flatMap(g => g.skills).filter(n => existsSync(join(root, n, 'SKILL.md')));
    if (selection.managePlugins && agent !== 'amp') result.plugins[agent] = readPluginInventory(agent, invoke);
  }
  return result;
}

export function main(argv) {
  let manifest, selection;
  try {
    manifest = JSON.parse(readFileSync(new URL('./skills.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
    selection = plan(argv, manifest);
  } catch (error) { console.error(error.message); return 2; }
  if (selection.help) { console.log(help); return 0; }
  if (selection.ampWarning) console.error('Amp: standalone skills only. Marketplace plugins, their agents, and their hooks are not installed or updated for Amp.');
  if (!selection.dryRun) {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 20)) { console.error('Node.js 22.20 or newer is required.'); return 1; }
    try { selection = plan(argv, manifest, inventoryFor(selection, manifest)); }
    catch (error) { console.error(error.message); return 1; }
  }
  for (const { tool, args, condition } of selection.commands) console.log(`${condition ? `[${condition}] ` : ''}${tool} ${args.join(' ')}`);
  if (selection.dryRun) return 0;
  if (!selection.commands.length) console.log('No changes needed. Installed and disabled items were preserved.');
  return execute(selection.commands);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
