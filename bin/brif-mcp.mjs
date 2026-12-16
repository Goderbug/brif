#!/usr/bin/env node
const [action, host, ...more] = process.argv.slice(2);
const usage = 'Usage: brif-mcp <setup|doctor|uninstall> [codex]\n' +
  '  setup      Install or update the local Codex plugin and check this project\n' +
  '  doctor     Check the panel, tools, Skill and hook trust without starting a chat\n' +
  '  uninstall  Remove the managed plugin registration and keep local Briefs';
if (['help', '--help', '-h'].includes(action)) {
  console.log(usage);
} else if (['--version', '-v'].includes(action)) {
  console.log((await import('../installer/codex.mjs')).version);
} else if (!action || action.startsWith('--')) {
  await import('../src/server.mjs');
} else {
  try {
    if (!['setup','install','upgrade','uninstall','doctor'].includes(action) ||
        (host !== undefined && host !== 'codex') || more.length) throw Error(usage);
    if (Number(process.versions.node.split('.')[0]) < 20) throw Error('Brif requires Node.js 20 or later.');
    if (action !== 'doctor') (await import('../installer/codex.mjs')).manageCodex(action);
    if (action !== 'uninstall') await (await import('../installer/doctor.mjs')).doctor();
  } catch (e) {
    console.error(e.code === 'ENOENT' && e.path === 'codex'
      ? 'Codex CLI not found. Install the Codex CLI and check "codex --version" in this terminal. https://developers.openai.com/codex/cli/'
      : e.message);
    process.exitCode = 1;
  }
}
