#!/usr/bin/env node
const [action, host] = process.argv.slice(2);
if (['install','upgrade','uninstall','doctor'].includes(action)) {
  try {
    if (host !== 'codex') throw Error('Usage: brif-mcp <install|upgrade|uninstall|doctor> codex');
    if (action !== 'doctor') (await import('../installer/codex.mjs')).manageCodex(action);
    if (action !== 'uninstall') await (await import('../installer/doctor.mjs')).doctor();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
} else {
  await import('../src/server.mjs');
}
