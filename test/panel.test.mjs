import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { BriefStore } from '../src/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(),'brif-panel-'));
const store = new BriefStore(dir);
const saved = store.recordDelta({sessionId:'A',type:'established',text:'Shared decision',title:'Past Brief'}).brief;
const server = spawn(process.execPath,['bin/brif-mcp.mjs','--host=codex','--data_dir='+dir]);
const calls = [];
let threadId = 'B';
const dom = new JSDOM(fs.readFileSync('ui/dist/app.html','utf8'), {
  virtualConsole: new VirtualConsole(), url:'https://example.org',runScripts:'dangerously',pretendToBeVisual:true,
  beforeParse(w) {
    Object.assign(w,{ResizeObserver:class{observe(){} disconnect(){}},TextEncoder,TextDecoder,
      structuredClone,ReadableStream,Response,Request,Headers,matchMedia:()=>({matches:false,addEventListener(){}})});
    const reply = data => setImmediate(()=>w.dispatchEvent(new w.MessageEvent('message',{source:w,data})));
    w.postMessage = m => {
      if (m.method==='ui/initialize') {
        reply({id:m.id,jsonrpc:'2.0',result:{protocolVersion:m.params.protocolVersion,hostInfo:{name:'codex',version:'1'},
          hostCapabilities:{message:{},serverTools:{},updateModelContext:{}},hostContext:{locale:'zh-CN'}}});
      } else if (m.method==='tools/call') {
        calls.push(m.params.name);
        m.params._meta={threadId};
        server.stdin.write(JSON.stringify(m)+'\n');
      } else if (m.id!=null) {
        calls.push(m.method);
        reply({id:m.id,jsonrpc:'2.0',result:{}});
      }
    };
    createInterface({input:server.stdout}).on('line',l=>reply(JSON.parse(l)));
  },
});
const doc=dom.window.document;
async function wait(selector) {
  for (let i=0;i<200;i++) {
    const el=doc.querySelector(selector);
    if (el) return el;
    await sleep(20);
  }
  throw Error('Missing '+selector+' '+doc.body.textContent.slice(-350));
}
try {
  (await wait('[data-toggle-menu]:enabled')).click();
  (await wait('[data-select-brief="'+saved.id+'"]')).click();
  assert.match((await wait('article')).textContent,/Shared decision/);
  await sleep(1650);
  assert.match(doc.querySelector('article').textContent,/Shared decision/);
  assert.equal(calls.filter(n=>n==='brief_select').length,1);
  assert(calls.every(n=>['brief_get_state','brief_select'].includes(n)));
  assert.equal(store.getState().sessions.B.attached,false);
  (await wait('[data-attach]:enabled')).click();
  await wait('[data-detach]:enabled');
  assert.equal(calls.filter(n=>n==='ui/update-model-context').length,1);
  store.recordDelta({sessionId:'A',type:'established',text:'From another session'});
  dom.window.dispatchEvent(new dom.window.Event('focus'));
  await wait('article + article');
  assert.equal(calls.filter(n=>n==='ui/update-model-context').length,2);
  const pending=store.recordDelta({sessionId:'B',expectedBriefId:saved.id,items:[
    {type:'assumed',text:'入口放菜单栏'}, {type:'assumed',text:'仅支持桌面端'},
  ]}).brief.commits.filter(c=>c.type==='assumed');
  dom.window.dispatchEvent(new dom.window.Event('focus'));
  (await wait('[data-confirm-c="'+pending[0].id+'"]:enabled')).click();
  await wait('body:not(:has([data-confirm-c="'+pending[0].id+'"]))');
  (await wait('[data-kill-c="'+pending[1].id+'"]:enabled')).click();
  await wait('body:not(:has([data-kill-c="'+pending[1].id+'"]))');
  const updated=store.getSnapshot({sessionId:'B'}).brief.commits;
  assert.deepEqual(pending.map(p=>updated.find(c=>c.id===p.id).type),['established','killed']);
  console.log('PASS sidebar confirm and reject pending assumptions');
  const raw = '  ```text\n      ROOT\n   ┌───┴───┐\n   A       B\n  </pre><script>BAD</script>\n```\n';
  const paste=new dom.window.Event('paste',{bubbles:true,cancelable:true});
  paste.clipboardData={getData:()=>raw};
  const updateCount=()=>calls.filter(n=>n==='ui/update-model-context').length;
  const before=updateCount();
  doc.body.dispatchEvent(paste);
  assert.equal((await wait('#clipBody')).value,raw);
  const fill=async (selector,value)=>{
    const input=await wait(selector);
    input.value=value;
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  };
  const action=async name=>(await wait('[data-clip-action="'+name+'"]:enabled')).click();
  await fill('#clipTitle','产品底层逻辑');
  await action('save');
  const link=await wait('.clip-link');
  assert.match(link.textContent,/产品底层逻辑/);
  assert(!link.textContent.includes('ROOT'));
  assert.equal(before,updateCount());
  const clipId=link.dataset.openClip;
  const target={expectedBriefId:saved.id,sessionId:'B',id:clipId,action:'read'};
  assert.equal(store.manageClip(target).text,raw);
  assert(!JSON.stringify(store.getSnapshot({sessionId:'B'})).includes('ROOT'));
  assert.throws(()=>store.manageClip({...target,sessionId:'X'}),/STALE_BINDING/);
  assert.throws(()=>store.saveClip({...target,sessionId:'X',text:raw}),/STALE_BINDING/);
  link.click();
  assert.match((await wait('.clip-reader pre')).textContent,/   A       B/);
  assert(!doc.querySelector('.clip-reader script'));
  await action('toggle');
  assert.equal(doc.querySelector('.clip-reader pre').textContent,raw);
  await action('rename');
  await fill('#clipTitle','新标题');
  await action('update');
  assert.equal((await wait('.clip-title')).textContent,'新标题');
  await action('back');
  (await wait('[data-filter="active"]')).click();
  assert(!doc.querySelector('[data-open-clip]'));
  (await wait('[data-filter="clips"]')).click();
  assert(!doc.querySelector('.commit'));
  (await wait('.clip-card')).click();
  await action('quote');
  await sleep(60);
  assert.equal(updateCount(),before+1);
  await action('remove');
  await action('delete');
  await wait('.empty-state');
  assert.equal(store.getSnapshot({sessionId:'B'}).brief.clips.length,0);
  (await wait('[data-filter="full"]')).click();
  console.log('PASS clip paste, isolated read, safe rendering, rename, filters, explicit quote and deletion');
  const gesture=async type=>{
    const row=await wait('.settled-row .node-text');
    return row.dispatchEvent(new dom.window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:100,clientY:55}));
  };
  assert(!doc.querySelector('.entry-tools'));
  assert.equal(await gesture('contextmenu'),false);
  (await wait('.entry-menu [data-entry="edit"]')).click();
  await wait('#decisionText');
  doc.querySelector('[data-entry="cancel"]').click();
  const entry=async name=>(await wait('[data-entry="'+name+'"]:enabled')).click();
  const key=(key,extra={})=>doc.querySelector('#decisionText').dispatchEvent(
    new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
  const first=()=>store.getSnapshot({sessionId:'B'}).brief.commits[0];
  const original=first();
  await gesture('dblclick');
  await fill('#decisionText','临时内容');
  key('Escape');
  assert.equal(first().text,original.text);
  await gesture('dblclick');
  const edited='工作流\n```text\n   a──b\n```';
  await fill('#decisionText',edited);
  key('Enter',{shiftKey:true});
  key('Enter',{isComposing:true});
  assert(doc.querySelector('#decisionText'));
  key('Enter');
  await wait('.settled-row pre');
  assert.equal(first().text,edited);
  assert.equal(first().id,original.id);
  await gesture('contextmenu');
  await entry('restore_assumed');
  (await wait('[data-confirm-c="'+original.id+'"]:enabled')).click();
  await wait('.settled-row pre');
  await gesture('contextmenu');
  await entry('delete');
  await wait('body:not(:has(.settled-row pre)) [data-run-undo]');
  assert.notEqual(first().id,original.id);
  doc.querySelector('[data-run-undo]').click();
  await wait('.settled-row pre');
  assert.deepEqual(first(),{...original,text:edited});
  await gesture('contextmenu');
  await entry('clip');
  const converted=await wait('.clip-link');
  assert.equal(converted.closest('article'),doc.querySelector('article'));
  converted.click();
  await wait('.clip-reader');
  await action('toggle');
  assert.equal(doc.querySelector('.clip-reader pre').textContent,edited);
  await action('back');
  assert.notEqual(first().id,original.id);
  console.log('PASS confirmed edit, IME, Escape, return to review, deletion undo and conversion in place');
  threadId='C';
  dom.window.dispatchEvent(new dom.window.Event('focus'));
  await wait('[data-attach]:enabled');
  assert(!doc.querySelector('article'));
  (await wait('[data-attach]:enabled')).click();
  await wait('[data-detach]:enabled');
  const s=store.getState();
  assert.equal(s.sessions.B.briefId,saved.id);
  assert.notEqual(s.sessions.C.briefId,saved.id);
  assert.deepEqual(s.workspaces,{});
  threadId=undefined;
  dom.window.dispatchEvent(new dom.window.Event('focus'));
  await wait('[role=alert]');
  assert(doc.querySelector('[data-attach]:disabled'));
  assert(!calls.includes('ui/message'));
  console.log('PASS panel selection, poll, attach, new thread and blank attach without chat prompts');
} finally {
  dom.window.close();
  server.kill();
  fs.rmSync(dir,{recursive:true,force:true});
}
