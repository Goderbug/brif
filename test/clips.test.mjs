import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BriefStore } from '../src/store.mjs';
import { buildTurnContext } from '../src/bridge.mjs';

const dataDir=fs.mkdtempSync(path.join(os.tmpdir(), 'brif-clips-'));
try {
  const a={sessionId:'A'}, b={sessionId:'B'};
  const s=new BriefStore(dataDir);
  const text='   ROOT\n  ┌─┴─┐\n  左  右\n';
  const fresh=s.saveClip({...a,expectedBriefId:'',title:'Diagram',text}).brief;
  assert.equal(fresh.status,'draft');
  assert.equal(fresh.commits.length,0);
  assert.equal(fresh.clips[0].position,0);
  assert(!('text' in fresh.clips[0]));
  const target={...a,expectedBriefId:fresh.id,id:fresh.clips[0].id,action:'read'};
  assert.equal(new BriefStore(dataDir).manageClip(target).text,text);
  assert.throws(()=>s.saveClip({...a,expectedBriefId:'',text}),/STALE_BINDING/);
  assert.throws(()=>s.saveClip({...target,text:' '}),/Clip/);
  s.attachBrief(a);
  const turn=()=>buildTurnContext({...a,dataDir});
  assert(!turn().text.includes('ROOT'));
  s.saveClip({...target,text:'private body',title:'Note'});
  assert.equal(turn().shouldInject,false);
  assert.equal(s.getSnapshot(a).brief.clips.length,2);
  assert.throws(()=>s.manageClip({...target,...b}),/STALE_BINDING/);
  s.selectBrief(fresh.id,b);
  assert.equal(s.manageClip({...target,...b}).text,text);
  const second=s.createBrief(a).brief;
  assert.throws(()=>s.manageClip({...target,action:'delete'}),/STALE_BINDING/);
  assert.equal(s.getSnapshot(a).brief.id,second.id);
  assert.equal(s.getSnapshot(b).brief.clips.length,2);
  console.log('PASS clip persistence, independent drafts, no hook replay or cross-target writes');
} finally { fs.rmSync(dataDir,{recursive:true,force:true}); }
