// Replay the same tool decisions through both adapters. This exercises delivery,
// not the model's choice of tool when it sees a natural-language prompt.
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
function parity(pattern) {
  const codex=run('src/adapters/codex-hook.mjs',{session_id:scope.sessionId, hook_event_name:'UserPromptSubmit'});
  const agy=run('hooks/session-bridge.mjs',{conversationId:scope.sessionId,hookEventName:'PreInvocation',invocationNum:0});
  const c=codex.hookSpecificOutput?.additionalContext || '';
  const a=agy.injectSteps?.[0].systemMessage.systemMessage || '';
  if (!pattern) return assert.deepEqual([c,a],['','']);
  if (!c.includes('[brif inactive]')) {
    assert.match(c,/brief Skill/);
    assert.doesNotMatch(c,/clear new decisions only/);
    assert.equal(JSON.parse(c.split('\n').at(-1)),a);
  }
  assert.match(a,pattern);
}
try {
  const store=new BriefStore(dir);
  const expectedBriefId=store.attachBrief(scope).brief.id;
  const guarded={...scope,expectedBriefId};
  store.registerConsumer('mcp-test',scope);
  parity(/ACTIVE BRIEF/);
  const record=(type,text)=>store.recordDelta({...guarded,type,text}).brief.commits.find(c=>c.text===text).id;
  record('established','首版只做 Mac');
  parity(/Confirmed:.*首版只做 Mac/s);
  const menu=record('assumed','考虑菜单栏入口');
  parity(/AI Assumed.*考虑菜单栏入口/s);
  const mode=record('assumed','默认开启预览');
  parity(/AI Assumed.*默认开启预览/s);
  store.triageCommit({...scope,origin:'human',id:mode,action:'confirm'});
  parity(/用户确认了：默认开启预览.*Confirmed:.*默认开启预览/s);
  parity();
  store.triageCommit({...scope,origin:'human',id:menu,action:'kill',reason:'不需要额外入口'});
  parity(/用户排除了：考虑菜单栏入口.*Ruled Out:.*考虑菜单栏入口/s);
  assert.deepEqual(store.consumeEvents('mcp-test',{...scope,briefId:expectedBriefId}).map(e=>e.action),['confirm','kill']);
  record('turn','开始做安装体验');
  parity(/Latest direction: 开始做安装体验/);
  parity();
  store.detachBrief({...scope,origin:'human'});
  parity(/停止了应用/);
  parity();
  assert.throws(()=>store.triageCommit({...guarded,id:menu,action:'confirm'}),/STALE_BINDING/);
  assert.throws(()=>store.recordDelta({...guarded,type:'assumed',text:'late'}),/STALE_BINDING/);
  console.log('PASS both host hooks deliver matching decisions, assumptions, panel receipts and phase changes');
} finally {fs.rmSync(dir,{recursive:true,force:true});}
