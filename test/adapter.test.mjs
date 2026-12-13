import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BriefStore } from '../src/store.mjs';
import { createAdapter } from '../src/adapters/index.mjs';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'brif-guard-'));
try {
  const store = new BriefStore(temp);
  const prev = store.recordDelta({workspace:'/example', type:'established', text:'private workspace'});
  const profile = createAdapter({host:'antigravity'}, '');
  assert.equal(profile.resolve({sessionId:'stale'}, {conversationId:'live'}).scope.sessionId,'live');
  assert.equal(profile.pane['com.google.antigravity/ui'].entrypoints[0].type,'aux_pane');
  assert.equal(createAdapter({},'').resolve({workspace:'a'}).missing,false);
  const batch = ['brief_open','brief_get_state','brief_record_delta','brief_select','brief_create','brief_attach','brief_detach','stop_doing_add'].map((name,id) =>
    JSON.stringify({id,method:'tools/call',params:{name, arguments:{id:prev.brief.id, title:'x',type:'established',text:'x'}}}));
  for (const host of ['codex','antigravity']) {
    const out = spawnSync(process.execPath,['bin/brif-mcp.mjs','--host='+host,'--workspace=/example','--data_dir='+temp],
      {input:batch.join('\n')+'\n',encoding:'utf8'});
    assert.equal(out.status,0,out.stderr);
    const replies = out.stdout.trim().split('\n').map(s=>JSON.parse(s).result);
    assert.equal(replies.length,batch.length);
    for (const r of replies.slice(0,2)) {
      assert.equal(r.structuredContent.needsSessionBind,true);
      assert.equal(r.structuredContent.brief,null);
    }
    for (const r of replies.slice(2)) assert.match(r.content[0].text,/SESSION_REQUIRED/);
  }
  assert.equal(store.getSnapshot({workspace:'/example'}).brief.commits.length,1);
  const scope = { sessionId:'session' };
  const first = store.attachBrief(scope).brief.id;
  const delta = {...scope, expectedBriefId:first, type:'established', text:'only once'};
  store.recordDelta(delta);
  store.detachBrief(scope);
  assert.throws(()=>store.recordDelta(delta), /STALE_BINDING/);
  store.createBrief(scope);
  store.attachBrief(scope);
  assert.throws(()=>store.recordDelta(delta), /STALE_BINDING/);
  assert.equal(store.getSnapshot(scope).brief.commits.length,0);
  console.log('PASS identity loss, adapter routing and stale capture');
  const worker = `import { BriefStore } from './src/store.mjs';
    const s = new BriefStore(process.argv[1]);
    for (let n=0;n<12;n++) s.recordDelta({sessionId:'session', type:'established', text:process.argv[2]+'-'+n});`;
  await Promise.all([1,2,3,4].map(i=>promisify(execFile)(process.execPath,
    ['--input-type=module','-e',worker,temp,String(i)])));
  const items=store.getSnapshot(scope).brief.commits;
  assert.equal(items.length,48);
  assert.equal(new Set(items.map(c=>c.text)).size,48);
  for (const damaged of ['{','{}','{"version":999,"briefs":[{}]}']) {
    fs.writeFileSync(store.briefPath,damaged);
    assert.throws(()=>store.getState());
    assert.equal(fs.readFileSync(store.briefPath,'utf8'),damaged);
  }
  console.log('PASS simultaneous writers and invalid data preservation');
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
