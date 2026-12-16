import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const { version, description } = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
export const marketplace = 'brif-local';
const plugin = 'brif@' + marketplace;
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}

export function codexHooks(command = 'node "${PLUGIN_ROOT}/src/adapters/codex-hook.mjs"') {
  const entry = { hooks: [{ type: 'command', command, timeout: 5 }] };
  return { hooks: { SessionStart: [entry], UserPromptSubmit: [entry] } };
}

export function buildMarketplace(dir) {
  const dest = path.join(dir, 'plugins/brif');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of ['src', 'bin', 'installer', 'ui/dist', 'skills', 'package.json', 'LICENSE', 'CHANGELOG.md', 'docs/installation.md']) {
    fs.cpSync(path.join(root, file), path.join(dest, file), { recursive: true, force: false, errorOnExist: true });
  }
  write(path.join(dest, '.codex-plugin/plugin.json'), {
    name: 'brif', version, description, skills: './skills/', mcpServers: './.mcp.json',
    interface: { displayName: 'Brif', shortDescription: 'Track decisions and save clips alongside your chat.',
      defaultPrompt: ['Open Brif for this conversation.'] },
  });
  write(path.join(dest, 'hooks/hooks.json'), codexHooks());
  write(path.join(dest, '.mcp.json'), {
    mcpServers: { brif: { command: 'node', cwd: '.', args: ['./bin/brif-mcp.mjs', '--host=codex'] } },
  });
  write(path.join(dir, '.agents/plugins/marketplace.json'), {
    name: marketplace, interface: { displayName: 'Brif' },
    plugins: [{ name: 'brif', source: { source: 'local', path: './plugins/brif' },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }],
  });
}

const receipt = '.brif-install.json';
function digest(dir) {
  const h = createHash('sha256');
  for (const file of fs.readdirSync(dir, { recursive:true }).sort()) {
    if (file === receipt) continue;
    const target = path.join(dir,file);
    const stat = fs.lstatSync(target);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw Error('Unexpected file in plugin: ' + target);
    h.update(file).update('\0').update(fs.readFileSync(target)).update('\0');
  }
  return h.digest('hex');
}

export function manageCodex(action) {
  const home = path.resolve(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'));
  const dir = path.join(home, 'brif-marketplace');
  const cli = (...args) => execFileSync('codex', args, { encoding: 'utf8', timeout: 45000 });
  const servers = JSON.parse(cli('mcp', 'list', '--json'));
  const matches = servers.filter(s => s.name === 'brif' || s.name === 'brief-card');
  if (matches.length > 1) throw Error('Multiple Brif services found. Resolve duplicates first.');
  const installed = matches[0];
  const registered = JSON.parse(cli('plugin','marketplace','list','--json')).marketplaces.find(m=>m.name===marketplace);
  const existing = fs.existsSync(dir);
  if (registered && (!existing || fs.realpathSync(registered.root) !== fs.realpathSync(dir))) {
    throw Error('brif-local is already managed by a different installation. No changes made.');
  }
  if (existing && !fs.existsSync(path.join(dir,receipt))) throw Error('Unmanaged marketplace directory. No changes made.');
  const previous = existing && JSON.parse(fs.readFileSync(path.join(dir,receipt),'utf8'));
  if (existing && previous.digest !== digest(dir)) throw Error('Local marketplace changed. Back up and reconcile edits first.');
  if (installed) {
    const cwd = installed.transport?.cwd;
    const cache = previous && path.join(home,'plugins/cache',marketplace,'brif',previous.version);
    if (!registered || !cache || !cwd || !fs.existsSync(cache) || fs.realpathSync(cwd)!==fs.realpathSync(cache)) {
      throw Error('Existing manual Brif registration. Preserve its data_dir and resolve the duplicate before installing. No changes made.');
    }
    if (digest(cache) !== digest(path.join(dir,'plugins/brif'))) throw Error('Installed plugin files changed. Preserve local edits before continuing.');
  }
  if (action === 'uninstall') {
    if (!registered) throw Error('No managed Brif marketplace found.');
    cli('plugin','remove',plugin);
    cli('plugin','marketplace','remove',marketplace);
    console.log('Removed plugin registration. Brief data and local source retained.');
    return;
  }
  if (installed && previous.version !== version && action === 'install') {
    throw Error('Managed Brif version '+previous.version+' found. Use setup to update it.');
  }
  if (previous && action === 'setup' && previous.version.localeCompare(version, 'en', {numeric:true}) > 0) {
    throw Error('Brif '+previous.version+' is newer. Get the latest installer from https://github.com/Goderbug/brif/releases/latest');
  }
  fs.mkdirSync(home, {recursive:true});
  const stage = fs.mkdtempSync(path.join(home,'.brif-stage-'));
  const backup = stage + '.previous';
  let swapped = false;
  try {
    buildMarketplace(stage);
    const next = digest(stage);
    write(path.join(stage,receipt),{version,digest:next});
    if (existing && previous.version === version && previous.digest !== next) {
      throw Error('Same version with different contents. Refusing to replace an existing build.');
    }
    if (!existing || previous.digest !== next) {
      if (existing) fs.renameSync(dir,backup);
      fs.renameSync(stage,dir);
      swapped = true;
    }
    if (!registered) cli('plugin','marketplace','add',dir);
    if (!installed || swapped) cli('plugin','add',plugin);
    const actual = JSON.parse(cli('mcp','get','brif','--json'));
    const target = path.join(home,'plugins/cache',marketplace,'brif',version);
    if (!actual.enabled || !actual.transport?.cwd || !fs.existsSync(target) ||
        fs.realpathSync(actual.transport.cwd) !== fs.realpathSync(target)) {
      throw Error('Plugin activation incomplete. Check codex mcp get brif before using this build.');
    }
    console.log(`Installed ${plugin} ${version}. Checking this project…`);
  } catch (err) {
    if (fs.existsSync(backup)) {
      if (swapped) fs.renameSync(dir,stage);
      fs.renameSync(backup,dir);
    }
    throw err;
  } finally {
    fs.rmSync(stage,{recursive:true,force:true});
  }
  if (fs.existsSync(backup)) console.log('Previous marketplace retained at '+backup);
}
