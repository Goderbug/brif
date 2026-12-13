import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BriefStore } from '../src/store.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brif hooks '));
const dir = path.join(tmp, 'local data');
const a = {sessionId:'A'}, b = {sessionId:'B'};
function run(input) {
  const raw = execFileSync(process.execPath, ['src/adapters/codex-hook.mjs', '--data_dir='+dir],
    { input, encoding:'utf8', env:{...process.env, HOME:tmp, BRIF_DATA_DIR:tmp} });
  assert(!raw.includes('PRIVATE PROMPT'));
  return JSON.parse(raw);
}
function turn(scope, source, extra={}) {
  const event = source ? 'SessionStart' : 'UserPromptSubmit';
  const out = run(JSON.stringify({session_id:scope.sessionId, hook_event_name:event,
    source, cwd:tmp, prompt:'PRIVATE PROMPT', ...extra})).hookSpecificOutput;
  if (out) assert.equal(out.hookEventName,event);
  return out?.additionalContext || '';
}
try {
  assert.deepEqual(run('invalid'),{});
  assert.equal(turn(a),'');
  assert(!fs.existsSync(dir));
  const store = new BriefStore(dir);
  const id = store.attachBrief(a).brief.id;
  const file = path.join(dir,'brief-state.json');
  const original = fs.readFileSync(file,'utf8');
  assert.equal(turn({}),'');
  assert.equal(turn(a,null,{agent_id:'sub'}),'');
  assert.equal(turn(b,'fork'),'');
  assert(turn(a,'startup').includes('[brif attached id='+id+']'));
  assert.equal(turn(a),'');
  for (const source of ['resume','compact','clear']) {
    assert(turn(a,source).includes(id));
    assert.equal(turn(a),'');
  }
  assert.equal(fs.readFileSync(file,'utf8'),original);
  store.selectBrief(id,b);
  assert.equal(turn(b),'');
  store.attachBrief(b);
  assert(turn(b).includes(id));
  store.recordDelta({...b,expectedBriefId:id,type:'established',text:'Shared decision'});
  assert(turn(a).includes('Shared decision'));
  assert.equal(turn(a),'');
  store.detachBrief(b);
  assert.match(turn(b),/brif inactive/);
  assert.equal(turn(b),'');
  assert(turn(a,'resume').includes(id));
  const other = store.createBrief({...a,title:'Other'}).brief.id;
  assert.match(turn(a),/brif inactive/);
  store.attachBrief(a);
  const switched = turn(a);
  assert(switched.includes(other) && !switched.includes('Shared decision'));
  assert.throws(()=>store.recordDelta({...a,expectedBriefId:id,text:'Wrong',type:'established'}),/STALE_BINDING/);
  console.log('PASS Codex hook restore, isolation, deduplication, shared edits, pause and switch');
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
