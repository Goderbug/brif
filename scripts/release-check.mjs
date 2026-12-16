import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { buildMarketplace, version, description } from '../installer/codex.mjs';

const run = (cmd, args, cwd=process.cwd()) => execFileSync(cmd,args,{cwd,stdio:'inherit',env:{...process.env,COPYFILE_DISABLE:'1'}});
const stage = fs.mkdtempSync(path.join(os.tmpdir(),'brif-pack-'));
const out = path.resolve('release');
fs.mkdirSync(out,{recursive:true});
try {
  run(process.execPath,['scripts/build-ui.mjs']);
  const name = 'brif-codex-' + version + '.tgz';
  const tree = path.join(stage, 'brif-codex');
  buildMarketplace(tree);
  // The same tarball works in npx and as a local Codex marketplace.
  const manifest = {name:'brif-mcp', version, description, license:'MIT', engines:{node:'>=20.0.0'},
    bin:{'brif-mcp':'plugins/brif/bin/brif-mcp.mjs'}};
  fs.writeFileSync(path.join(tree,'package.json'), JSON.stringify(manifest,null,2)+'\n');
  fs.copyFileSync('LICENSE',path.join(tree,'LICENSE'));
  fs.copyFileSync('docs/installation.md',path.join(tree,'README.md'));
  run('tar',['czf',name,'brif-codex'],stage);
  const check = path.join(stage, 'extract');
  fs.mkdirSync(check);
  run('tar',['xzf',path.join(stage,name)],check);
  const extracted = path.join(check,'brif-codex');
  const pkg = path.join(extracted,'plugins/brif');
  const json = file => JSON.parse(fs.readFileSync(path.join(extracted,file),'utf8'));
  assert.deepEqual(json('package.json'),manifest);
  assert.equal(json('.agents/plugins/marketplace.json').plugins[0].source.path,'./plugins/brif');
  assert.equal(json('plugins/brif/.codex-plugin/plugin.json').version,version);
  assert.deepEqual(Object.keys(json('plugins/brif/hooks/hooks.json').hooks).sort(),['SessionStart','UserPromptSubmit']);
  assert(json('plugins/brif/.mcp.json').mcpServers.brif.args.includes('--host=codex'));
  assert.deepEqual(fs.readdirSync(path.join(pkg,'src/adapters')).sort(), ['codex-hook.mjs','codex.mjs','index.mjs']);
  for (const file of ['CHANGELOG.md','docs/installation.md','skills/brief/SKILL.md','ui/dist/app.html','src/adapters/codex-hook.mjs','src/adapters/codex.mjs','installer/doctor.mjs','bin/brif-mcp.mjs']) {
    assert(fs.readFileSync(file).equals(fs.readFileSync(path.join(pkg,file))),file);
  }
  run(process.execPath,[path.join(pkg,'bin/brif-mcp.mjs'),'--help'],check);
  // Test the extracted files in isolation. The test harness is not shipped.
  fs.cpSync('test',path.join(pkg,'test'),{recursive:true});
  for (const test of ['server','events','sessions','bridge','codex-hook','codex-context','adapter','clips','confirmed','cli']) run(process.execPath,['test/'+test+'.test.mjs'],pkg);
  run(process.execPath,['test/panel.test.mjs']);
  if (process.argv.includes('--codex')) run(process.execPath,['test/release.test.mjs',pkg]);
  fs.copyFileSync(path.join(stage,name),path.join(out,name));
  const sum=createHash('sha256').update(fs.readFileSync(path.join(out,name))).digest('hex')+'  '+name;
  fs.writeFileSync(path.join(out,'SHA256SUMS'),sum+'\n');
  console.log(sum);
} finally { fs.rmSync(stage,{recursive:true,force:true}); }
