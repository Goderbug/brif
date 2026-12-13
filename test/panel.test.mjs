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
