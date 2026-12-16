import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { root, version } from './codex.mjs';

// The app-server catalog includes plugins and the effective project configuration.
// No prompt, model turn, or Brief mutation is needed to check installation.
export async function withCodex(check) {
  const child = spawn('codex', ['app-server'], { stdio: ['pipe','pipe','ignore'] });
  const input = createInterface({ input: child.stdout });
  let seq = 0;
  const pending = new Map();
  const fail = e => {
    for (const { reject } of pending.values()) reject(e);
    pending.clear();
  };
  child.once('error', fail);
  child.stdin.on('error', fail);
  child.once('exit', () => fail(new Error('Codex App Server exited')));
  input.on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const request = pending.get(msg.id);
    if (!request || msg.method) return;
    pending.delete(msg.id);
    if (msg.error) request.reject(new Error(msg.error.message));
    else request.resolve(msg.result);
  });
  const send = msg => child.stdin.write(JSON.stringify(msg) + '\n');
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out: ' + method));
    }, 20000);
    pending.set(id, {
      resolve: result => { clearTimeout(timer); resolve(result); },
      reject: err => { clearTimeout(timer); reject(err); },
    });
    send({ id, method, params });
  });
  try {
    await rpc('initialize', { clientInfo: { name: 'brif_doctor', version }, capabilities: { experimentalApi: true } });
    send({ method: 'initialized' });
    return await check(rpc);
  } finally {
    child.stdin.end();
    input.close();
    const timer = setTimeout(() => child.kill(), 2000);
    timer.unref();
    child.once('exit', () => clearTimeout(timer));
  }
}

export async function doctor() {
  const flags = execFileSync('codex', ['features','list'], { encoding:'utf8', timeout:10000 });
  let failed = false;
  let hooksReady = true;
  function report(ok, label, repair) {
    console.log(ok ? 'PASS' : 'FAIL', label, ok ? '' : '— ' + repair);
    if (!ok) failed = true;
  }
  const apps = /^enable_mcp_apps\s+.*true\s*$/m.test(flags);
  const appFlag = /^enable_mcp_apps\s/m.test(flags);
  console.log(apps ? 'PASS MCP Apps enabled' : 'WARN MCP Apps not confirmed');
  await withCodex(async rpc => {
    const list = (await rpc('skills/list', {cwds:[process.cwd()], forceReload:true})).data[0];
    const skills = list.skills.filter(s => (s.name === 'brief' || s.name.endsWith(':brief')) && s.enabled);
    const expected = fs.readFileSync(path.join(root,'skills/brief/SKILL.md'));
    report(skills.length === 1 && !!skills[0].path && fs.existsSync(skills[0].path) &&
      expected.equals(fs.readFileSync(skills[0].path)), 'brief Skill (' + skills.length + ')',
      'Check for missing, duplicate, disabled or outdated skills. Expected skills/brief/SKILL.md from this release.');
    try {
      const catalog = (await rpc('hooks/list', {cwds:[process.cwd()]})).data[0];
      for (const event of ['sessionStart','userPromptSubmit']) {
        const hooks = catalog.hooks.filter(h => h.eventName === event && h.command?.includes('/codex-hook.mjs'));
        if (hooks.length !== 1) hooksReady = false;
        report(hooks.length === 1, 'Brif ' + event + ' (' + hooks.length + ')',
          'Check plugin and project hooks. Keep one registration per event.');
        for (const h of hooks) {
          const ready = h.enabled && ['trusted','managed'].includes(h.trustStatus);
          if (!ready) hooksReady = false;
          console.log(ready ? 'PASS' : 'WARN', event, h.enabled ? h.trustStatus : 'disabled', h.sourcePath);
        }
      }
    } catch {
      hooksReady = false;
      console.log('UNVERIFIED Hook discovery unavailable. Check Codex version and /hooks.');
    }
    const status = (await rpc('mcpServerStatus/list', {serverName:'brif'})).data[0];
    const tools = status?.tools || {};
    report(['brief_open','brief_attach','brief_select','brief_record_delta','brief_clip_save','brief_clip_manage','brief_confirmed_action'].every(n => tools[n]) &&
      ['brief_record_delta','brief_triage_commit'].every(n => tools[n]?.inputSchema?.properties?.expectedBriefId),
      'Brif tools, guarded capture, assumption review and Clips', 'Check codex mcp get brif and update the plugin.');
    const meta = tools.brief_open?._meta;
    report(meta?.['openai/ui']?.entrypoints?.some(e => e.type === 'thread'), 'Thread entry declaration',
      'Check --host=codex and restart the server.');
    if (meta?.ui?.resourceUri) {
      const uri = meta.ui.resourceUri;
      const resource = await rpc('mcpServer/resource/read', {server:'brif',uri});
      const html = resource.contents[0]?.text || '';
      const digest = createHash('sha256').update(html).digest('hex').slice(0,12);
      report(uri.endsWith('/app-'+digest+'.html') && html === fs.readFileSync(path.join(root,'ui/dist/app.html'),'utf8'),
        'UI content and version', 'Reload the matching server and panel.');
    } else report(false,'UI content','Missing UI resource URI.');
  });
  console.log('\nBrif ' + version + ' · ' + (failed ? 'Setup incomplete. Resolve the errors above.' :
    !apps || !hooksReady ? 'Action needed before using the sidebar' : 'Checks passed in a new process'));
  if (!apps) console.log(appFlag
    ? '• To use the experimental panel, run: codex features enable enable_mcp_apps'
    : '• Check MCP Apps availability in your Codex version.');
  if (!hooksReady) console.log('• In Codex CLI, open /hooks and review Brif’s SessionStart and UserPromptSubmit. Automatic sync needs both hooks enabled and trusted.');
  if (failed) {
    console.log('Run the installer with doctor in this project to check again.');
    process.exitCode = 1;
  } else {
    console.log('• Reopen Codex desktop. In a new chat, ask “Open Brif” and click “Apply to chat”.');
    console.log('• Try “Let’s write a three-step guide. Maybe add a video.” Look for one decision and one pending idea.');
  }
  console.log('The current desktop session and automatic capture still need a live chat check.');
}
