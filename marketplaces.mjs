const namePattern = /^[a-z0-9][a-z0-9-]*$/;

export function validateMarketplaces(markets) {
  const names = new Set();
  for (const market of markets) {
    if (typeof market.name !== 'string' || !namePattern.test(market.name) || names.has(market.name) ||
        !/^[a-zA-Z0-9][\w-]*\/[a-zA-Z0-9][\w.-]*$/.test(market.source) ||
        !Array.isArray(market.plugins) || !market.plugins.length ||
        market.plugins.some(p => typeof p !== 'string' || !namePattern.test(p)) || new Set(market.plugins).size !== market.plugins.length) {
      throw new Error('Invalid or duplicate marketplace definition.');
    }
    names.add(market.name);
  }
}

export function readPluginInventory(agent, invoke) {
  const tool = agent === 'claude-code' ? 'claude' : 'codex';
  const markets = invoke(tool, ['plugin', 'marketplace', 'list', '--json'], true);
  const plugins = invoke(tool, ['plugin', 'list', '--json'], true);
  const result = agent === 'claude-code' ? { markets, plugins }
    : { markets: markets.marketplaces, plugins: plugins.installed };
  if (!Array.isArray(result.markets) || !Array.isArray(result.plugins) ||
      result.markets.some(m => typeof m.name !== 'string') ||
      result.plugins.some(p => typeof (agent === 'claude-code' ? p.id : p.pluginId) !== 'string' ||
        typeof p.enabled !== 'boolean' ||
        (agent === 'claude-code' && typeof p.scope !== 'string'))) {
    throw new Error(`${tool}: unrecognized plugin inventory; no changes made.`);
  }
  return result;
}

function repositoryOf(market) {
  const source = market.repo ?? market.marketplaceSource?.source;
  return typeof source === 'string' ? source.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').toLowerCase() : '';
}

export function pluginCommands(agents, markets, update, inventories, remove = []) {
  const commands = [];
  const allowed = new Set(markets.flatMap(m => m.plugins.map(p => `${p}@${m.name}`)));
  for (const id of remove) if (!allowed.has(id)) throw new Error(`Plugin is not managed by this installer: ${id}`);
  for (const agent of agents.filter(a => a !== 'amp')) {
    const tool = agent === 'claude-code' ? 'claude' : 'codex';
    const inventory = inventories?.[agent];
    const add = (args, condition) => commands.push({ tool, args, condition: inventory ? undefined : condition });
    for (const market of markets) {
      const registered = inventory?.markets.find(m => m.name === market.name);
      if (registered && !remove.length && repositoryOf(registered) !== market.source.toLowerCase()) {
        throw new Error(`${tool}: marketplace ${market.name} has a different or unrecognized source.`);
      }
      if (!remove.length) {
        if (!registered) add(['plugin', 'marketplace', 'add', market.source,
          ...(tool === 'codex' && market.name === 'open-pstack' ? ['--ref', 'main'] : [])], 'if marketplace missing');
        if (update && (registered || !inventory)) add(['plugin', 'marketplace', tool === 'claude' ? 'update' : 'upgrade', market.name], 'if marketplace already registered');
      }
      for (const plugin of market.plugins) {
        const id = `${plugin}@${market.name}`;
        const matches = inventory?.plugins.filter(p => (p.id ?? p.pluginId) === id) ?? [];
        if (tool === 'claude' && matches.some(p => p.scope !== 'user')) {
          throw new Error(`claude: ${id} also exists outside user scope; resolve its ownership manually.`);
        }
        const installed = matches[0];
        if (remove.length) {
          if (remove.includes(id) && (installed || !inventory)) {
            add(tool === 'claude' ? ['plugin', 'uninstall', id, '--scope', 'user', '--keep-data']
              : ['plugin', 'remove', id], 'if plugin installed');
          }
          continue;
        }
        // Re-adding a disabled Codex plugin can enable it. Preserve that choice.
        if (installed?.enabled === false) continue;
        if (!installed) add(tool === 'claude' ? ['plugin', 'install', id, '--scope', 'user']
          : ['plugin', 'add', id], 'if plugin missing');
        if (update && (installed || !inventory)) add(tool === 'claude'
          ? ['plugin', 'update', id, '--scope', 'user'] : ['plugin', 'add', id], 'if plugin installed and enabled');
      }
    }
  }
  return commands;
}
