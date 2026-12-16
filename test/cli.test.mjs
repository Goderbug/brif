import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'brif-cli-'));
const cli = (...args) => spawnSync(process.execPath, ['bin/brif-mcp.mjs', ...args], {
  encoding:'utf8', timeout:4500, input:'', env:{HOME:dir, CODEX_HOME:dir, PATH:dir},
});
try {
  const help=cli('--help');
  assert.equal(help.status,0);
  assert.equal(cli('--version').stdout.trim(),JSON.parse(fs.readFileSync('package.json','utf8')).version);
  assert.match(help.stdout,/setup.*doctor.*uninstall/);
  for (const arg of ['setup','doctor']) {
    const result=cli(arg);
    assert.equal(result.status,1);
    assert.match(result.stderr,/Codex CLI not found/);
  }
  for(const args of [['setup','other'],['setpu'],['install','codex','typo']]) {
    const result=cli(...args);
    assert.equal(result.status,1);
    assert.match(result.stderr,/Usage/);
  }
  assert.deepEqual(fs.readdirSync(dir),[]);
  console.log('PASS CLI help, invalid commands and missing Codex leave the local registry untouched');
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
