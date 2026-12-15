import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { buildMarketplace, version } from '../installer/codex.mjs';

const run = (cmd, args, cwd=process.cwd()) => execFileSync(cmd,args,{cwd,stdio:'inherit'});
const stage = fs.mkdtempSync(path.join(os.tmpdir(),'brif-pack-'));
const out = path.resolve('release');
fs.mkdirSync(out,{recursive:true});
try {
  const tgz='brif-mcp-'+version+'.tgz';
  const plugin='brif-codex-'+version+'.tgz';
  run('npm',['pack','--silent','--pack-destination',stage]);
  run('tar',['xzf',tgz],stage);
  const pkg=path.join(stage,'package');
  for (const file of ['CHANGELOG.md','docs/installation.md','skills/brief/SKILL.md','ui/dist/app.html','hooks/session-bridge.mjs','mcp_config.json','src/adapters/codex.mjs','installer/doctor.mjs']) {
    if (!fs.readFileSync(file).equals(fs.readFileSync(path.join(pkg,file)))) throw Error('Package mismatch: '+file);
  }
  for (const test of ['server','events','sessions','hooks','codex-hook','host-parity','adapter','clips','confirmed']) run(process.execPath,['test/'+test+'.test.mjs'],pkg);
  run(process.execPath,['test/panel.test.mjs']);
  if (process.argv.includes('--codex')) run(process.execPath,['test/release.test.mjs',pkg]);
  buildMarketplace(path.join(stage,'brif-codex'));
  run('tar',['czf',plugin,'brif-codex'],stage);
  const checksums=[tgz,plugin].map(name=>{
    fs.copyFileSync(path.join(stage,name),path.join(out,name));
    return createHash('sha256').update(fs.readFileSync(path.join(out,name))).digest('hex')+'  '+name;
  });
  fs.writeFileSync(path.join(out,'SHA256SUMS'),checksums.join('\n')+'\n');
  console.log(checksums.join('\n'));
} finally { fs.rmSync(stage,{recursive:true,force:true}); }
