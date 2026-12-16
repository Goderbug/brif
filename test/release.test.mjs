// Run against an unpacked npm release. Never use the developer's plugin registry
// or current workspace for installation tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'brif-release-'));
const root = path.resolve(process.argv[2] || '.');
const bin = path.join(root,'bin/brif-mcp.mjs');
const project = path.join(tmp,'empty-project');
const run = (file, ...args) => execFileSync(file,args,{encoding:'utf8',timeout:60000,stdio:'pipe'});
try {
  process.chdir(tmp);
  process.env.HOME=tmp;
  process.env.CODEX_HOME=path.join(tmp,'codex');
  process.env.USERPROFILE=tmp;
  delete process.env.BRIF_DATA_DIR;
  delete process.env.PLUGIN_DATA;
  delete process.env.CODEX_THREAD_ID;
  fs.mkdirSync(process.env.CODEX_HOME);
  fs.mkdirSync(project);
  process.chdir(project);
  for (const file of ['skills/brief/SKILL.md','ui/dist/app.html','src/adapters/codex-hook.mjs','installer/doctor.mjs','src/adapters/codex.mjs']) {
    assert(fs.statSync(path.join(root,file)).size>0,file);
  }
  const cli = action => run(process.execPath,bin,action,'codex');
  const { withCodex } = await import(pathToFileURL(path.join(root,'installer/doctor.mjs')));
  const first=run(process.execPath,bin,'setup');
  assert.match(first,/Apply to chat/);
  if (/untrusted/.test(first)) assert.match(first,/Action needed[\s\S]*\/hooks/);
  cli('install');
  run(process.execPath,bin,'setup');
  const check=run(process.execPath,bin,'doctor');
  assert.match(check,/PASS brief Skill/);
  assert.match(check,/PASS UI content and version/);
  console.log(check);
  await withCodex(async rpc => {
    const hooks = (await rpc('hooks/list',{cwds:[project]})).data[0].hooks.filter(h => h.pluginId === 'brif@brif-local');
    assert.deepEqual(hooks.map(h=>h.eventName).sort(), ['sessionStart','userPromptSubmit']);
    // Run the packaged commands directly in the fixture, without changing host trust.
    function simulate(thread, event) {
      const h = hooks.find(h=>h.eventName===event);
      const pluginRoot = path.dirname(path.dirname(h.sourcePath));
      const input = JSON.stringify({session_id:thread,hook_event_name:event[0].toUpperCase()+event.slice(1)});
      const env = {...process.env, PLUGIN_ROOT:pluginRoot, PLUGIN_DATA:path.join(tmp,'plugin-data')};
      return JSON.parse(execSync(h.command,{input,env,encoding:'utf8'})).hookSpecificOutput?.additionalContext || '';
    }
    const newThread = async () => (await rpc('thread/start',{ephemeral:true,cwd:project})).thread.id;
    const a = await newThread();
    const b = await newThread();
    async function call(threadId,tool,args={}) {
      const r=await rpc('mcpServer/tool/call',{threadId,server:'brif',tool,arguments:args});
      assert(!r.isError,JSON.stringify(r.content));
      assert.equal(r.structuredContent.sessionId,threadId);
      return r.structuredContent;
    }
    const id=(await call(a,'brief_attach',{origin:'human'})).brief.id;
    const savedClip = await call(a,'brief_clip_save',{expectedBriefId:id,title:'Sketch',text:'   A\n   │\n   B'});
    assert.equal(savedClip.brief.clips[0].kind,'diagram');
    assert.equal(savedClip.brief.commits.length,0);
    const record = (thread,text) => call(thread,'brief_record_delta',{expectedBriefId:id,type:'established',text});
    await record(a,'One');
    assert(simulate(a,'sessionStart').includes('One'));
    assert.equal(simulate(a,'userPromptSubmit'),'');
    assert.equal(simulate(b,'sessionStart'),'');
    assert((await call(b,'brief_get_state')).unbound);
    const selected=await call(b,'brief_select',{id,origin:'human'});
    assert.equal(selected.brief.status,'draft');
    assert.equal(selected.brief.commits[0].text,'One');
    await call(b,'brief_attach',{origin:'human'});
    await record(b,'Two');
    assert(simulate(a,'userPromptSubmit').includes('Two'));
    assert(simulate(b,'userPromptSubmit').includes(id));
    await call(b,'brief_detach',{origin:'human'});
    assert.match(simulate(b,'userPromptSubmit'),/brif inactive/);
    const old=await call(a,'brief_get_state');
    assert.equal(old.brief.status,'attached');
    assert.deepEqual(old.brief.commits.map(c=>c.text),['One','Two']);
    const entry=old.brief.commits[0];
    const action={expectedBriefId:id,expectedSessionId:a,id:entry.id,previousText:entry.text};
    const removed=await call(a,'brief_confirmed_action',{...action,action:'delete'});
    assert(removed.undoToken);
    const restored=await call(a,'brief_confirmed_action',{...action,action:'undo_delete',token:removed.undoToken});
    assert.deepEqual(restored.brief.commits,old.brief.commits);
    assert.match(simulate(a,'userPromptSubmit'),/恢复了已删除/);
    const pending = await call(a,'brief_record_delta',{expectedBriefId:id,type:'assumed',text:'菜单栏入口'});
    const item = pending.brief.commits.find(c=>c.type==='assumed');
    assert.match(simulate(a,'userPromptSubmit'),/AI Assumed.*菜单栏入口/s);
    await call(a,'brief_triage_commit',{id:item.id,action:'kill',origin:'human'});
    assert.match(simulate(a,'userPromptSubmit'),/用户排除了.*菜单栏入口/s);
    assert.equal(simulate(a,'userPromptSubmit'),'');
  });
  const data = path.join(tmp,'.brif','brief-state.json');
  const before = fs.readFileSync(data,'utf8');
  cli('uninstall');
  assert.equal(fs.readFileSync(data,'utf8'),before);
  cli('install');
  assert.equal(fs.readFileSync(data,'utf8'),before);
  const localSkill = path.join(process.env.CODEX_HOME,'brif-marketplace/plugins/brif/skills/brief/SKILL.md');
  const clean = fs.readFileSync(localSkill);
  fs.appendFileSync(localSkill,'local changes');
  assert.throws(()=>cli('upgrade'),/marketplace changed/);
  assert(fs.readFileSync(localSkill,'utf8').endsWith('local changes'));
  fs.writeFileSync(localSkill,clean);
  cli('uninstall');
  run('codex','mcp','add','brif','--','node',bin,'--host=codex');
  const config=path.join(process.env.CODEX_HOME,'config.toml');
  const original=fs.readFileSync(config,'utf8');
  assert.throws(()=>cli('install'),/Existing manual Brif/);
  assert.equal(fs.readFileSync(config,'utf8'),original);
  console.log('PASS packaged plugin, reinstall, two ephemeral threads, independent pause, data retention and manual conflict');
} finally {
  process.chdir(os.tmpdir());
  fs.rmSync(tmp,{recursive:true,force:true});
}
