// Check that each change reaches the next Codex turn exactly once.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BriefStore } from '../src/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brif-parity-'));
const scope = {sessionId:'shared-test'};
function run(file, input) {
  return JSON.parse(execFileSync(process.execPath,[file],{
    input:JSON.stringify(input),encoding:'utf8',env:{...process.env, BRIF_DATA_DIR:dir},
  }));
}
function expectContext(pattern) {
  const codex=run('src/adapters/codex-hook.mjs',{session_id:scope.sessionId, hook_event_name:'UserPromptSubmit'});
  const c = codex.hookSpecificOutput?.additionalContext || '';
  if (!pattern) return assert.equal(c, '');
  if (!c.includes('[brif inactive]')) {
    assert.match(c,/brief Skill/);
    assert.match(JSON.parse(c.split('\n').at(-1)),pattern);
  } else assert.match(c,pattern);
}
try {
  const store=new BriefStore(dir);
  const expectedBriefId=store.attachBrief(scope).brief.id;
  const guarded={...scope,expectedBriefId};
  store.registerConsumer('mcp-test',scope);
  expectContext(/ACTIVE BRIEF/);
  const record=(type,text)=>store.recordDelta({...guarded,type,text}).brief.commits.find(c=>c.text===text).id;
  record('established','首版只做 Mac');
  expectContext(/Confirmed:.*首版只做 Mac/s);
  const menu=record('assumed','考虑菜单栏入口');
  expectContext(/AI Assumed.*考虑菜单栏入口/s);
  const mode=record('assumed','默认开启预览');
  expectContext(/AI Assumed.*默认开启预览/s);
  store.triageCommit({...scope,origin:'human',id:mode,action:'confirm'});
  expectContext(/用户确认了：默认开启预览.*Confirmed:.*默认开启预览/s);
  expectContext();
  store.triageCommit({...scope,origin:'human',id:menu,action:'kill',reason:'不需要额外入口'});
  expectContext(/用户排除了：考虑菜单栏入口.*Ruled Out:.*考虑菜单栏入口/s);
  assert.deepEqual(store.consumeEvents('mcp-test',{...scope,briefId:expectedBriefId}).map(e=>e.action),['confirm','kill']);
  record('turn','开始做安装体验');
  expectContext(/Latest direction: 开始做安装体验/);
  expectContext();
  store.detachBrief({...scope,origin:'human'});
  expectContext(/brif inactive.*Stop automatic capture/);
  expectContext();
  assert.throws(()=>store.triageCommit({...guarded,id:menu,action:'confirm'}),/STALE_BINDING/);
  assert.throws(()=>store.recordDelta({...guarded,type:'assumed',text:'late'}),/STALE_BINDING/);
  console.log('PASS Codex receives decisions, assumptions, panel receipts and phase changes');
} finally {fs.rmSync(dir,{recursive:true,force:true});}
