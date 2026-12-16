// Search the summary index locally. Only the selected row requests a read-only preview.
const pad = n => String(n).padStart(2, '0');
function stamp(value, full = false) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return '';
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const day = `${pad(date.getMonth()+1)}/${pad(date.getDate())}`;
  const today = new Date();
  if (full) return `${date.getFullYear()}/${day} ${time}`;
  if (today.toDateString() === date.toDateString()) return time;
  return today.getFullYear() === date.getFullYear() ? day : `${date.getFullYear()}/${day}`;
}

export function briefName(brief, untitled) {
  if (brief?.title && !['New Brief','新 Brief'].includes(brief.title)) return brief.title;
  const summary = brief?.summary?.trim();
  if (summary) {
    const line = summary.split('\n',1)[0];
    const chars = Array.from(line);
    return chars.length > 48 ? chars.slice(0,48).join('')+'…' : line;
  }
  const date = stamp(brief?.updatedAt,true);
  return [untitled,date.replace(new Date().getFullYear()+'/', '')].filter(Boolean).join(' · ');
}

const batch = 24;
const fold = s => s.normalize('NFKC').toLowerCase();
export function makeIndex(briefs, untitled) {
  return briefs.map(b => {
    const name = briefName(b, untitled);
    const date = stamp(b.updatedAt, true);
    const preview = b.summary?.trim() || '';
    const detail = preview && !preview.startsWith(name.replace(/…$/, '')) ? preview : '';
    return { ...b, name, date, detail, shortDate:stamp(b.updatedAt), titleKey:fold(name),
      search:fold([name,b.title,preview,date].join(' ')), time:Date.parse(b.updatedAt) || 0 };
  }).sort((a,b) => Number(!!b.isActive) - Number(!!a.isActive) || b.time-a.time);
}

export function createSwitcher(briefs, {label, t, esc, svg, scope, attached}) {
  const rows = makeIndex(briefs, label('未命名','Untitled'));
  const prompt = label('搜索标题或摘要','Search titles or summaries');
  const nameHint = label('Brief 标题（可留空）','Title (optional)');
  const state = {scope, query:'', name:'', creating:false, limit:batch, render, results, nextPage};
  let matches = rows;
  function item(b) {
    const checked = b.isActive ? `<span class="current-tick">${svg.check}</span>` : '';
    const count = b.commitCount || 0;
    const entries = label(`${count} 条记录`,count === 1 ? '1 entry' : `${count} entries`);
    const detail = b.detail || [b.name.endsWith(b.date.slice(5)) ? '' : b.date, entries].filter(Boolean).join(' · ');
    return `<button class="brief-menu-item${b.isActive?' active':''}" type="button" data-preview-brief="${esc(b.id)}"
      ${b.isActive?'aria-current="true"':''} ${state.locked?'disabled':''} title="${esc([b.name,b.detail,b.date].filter(Boolean).join('\n'))}">
      <span class="brief-menu-line"><span class="brief-menu-name">${esc(b.name)}</span>
        ${checked}${b.status === 'attached' ? `<span class="brief-menu-badge">${esc(t('menuMounted'))}</span>` :
          b.detail ? `<time>${esc(b.shortDate)}</time>` : ''}
      </span><span class="brief-menu-detail">${esc(detail)}</span></button>`;
  }
  function nextPage() {
    const start = state.limit;
    state.limit += batch;
    return matches.slice(start,state.limit).map(item).join('');
  }
  function results() {
    const query = fold(state.query.trim());
    const words = query.split(/\s+/);
    // Within each tier preserve the current Brief and recency order.
    const rank = b => b.titleKey===query ? 0 : b.titleKey.includes(query) ? 1 : 2;
    matches = query ? rows.filter(b=>words.every(w=>b.search.includes(w))).sort((a,b)=>rank(a)-rank(b)) : rows;
    const group = query ? label('搜索结果','Results') : label('最近更新','Recently updated');
    const visible = matches.slice(0,state.limit);
    const empty = query ? label('没有匹配的 Brief','No matching Briefs') : label('还没有 Brief','No Briefs yet');
    return `<div class="brief-list-label" role="status">${group} · ${matches.length}</div>
      <div class="brief-menu-list">${visible.map(item).join('') || `<p class="brief-no-results">${empty}</p>`}
      ${visible.length < matches.length ? `<button type="button" data-more-briefs="${matches.length}">${label('显示更多','Show more')}</button>` : ''}</div>`;
  }
  function previewPanel(p) {
    const b = p.data;
    const meta = rows.find(row=>row.id===p.id);
    const labels = {
      established:label('已确认','Confirmed'), assumed:label('待确认','Pending'),
      killed:label('已排除','Dropped'), turn:label('转向','Change'), clip:label('摘录','Clips')
    };
    const entries = b ? [...b.commits, ...b.clips.map(c=>({type:'clip',text:c.title}))] : [];
    const title = b && b.title && !['New Brief','新 Brief'].includes(b.title) ? b.title : meta?.name;
    const note = attached ? label('切换会暂停记录，应用新 Brief 后继续。','Switching pauses recording. Apply the new Brief to resume.') :
      label('切换后可选择是否应用到对话。','You can apply it to this chat after switching.');
    return `<div class="brief-menu-bar preview-heading">
        <button data-back-brief="1">‹ ${label('返回列表','Back')}</button>
        <span>${label('只读预览','Read-only preview')}</span>
      </div>
      <div class="preview-content" tabindex="0" aria-live="polite">
        <h2>${esc(title)}</h2>
        ${!b ? `<p>${p.error ? label('无法读取，请返回列表重试。','Could not load. Go back and retry.') : label('读取中…','Loading…')}</p>` :
          `<div class="preview-info">${esc(stamp(b.updatedAt,true))} · ${b.commits.length} ${label('条记录','entries')} · ${b.clips.length} ${label('条摘录','clips')}</div>
          ${entries.map(c=>`<p class="preview-entry ${esc(c.type)}"><span>${esc(labels[c.type])}</span>${esc(c.text)}</p>`).join('') ||
            `<p>${label('这份 Brief 还是空的。','This Brief is empty.')}</p>`}`}
      </div>
      ${b ? `<div class="preview-foot">
        <span>${note}</span>
        <button class="menu-primary" data-confirm-switch="${esc(b.id)}">${label('切换到这份 Brief','Switch to this Brief')}</button>
      </div>` : ''}`;
  }
  function render(locked, current) {
    state.locked = locked;
    const bar = state.creating ?
      `<input id="newBriefName" aria-label="${nameHint}" placeholder="${nameHint}" value="${esc(state.name)}">
      <button class="menu-primary" data-submit-brief="1">${label('创建','Create')}</button>
      <button data-cancel-brief="1">${label('取消','Cancel')}</button>` :
      `<label class="brief-search">${svg.search}<input type="search" id="briefSearch" autocomplete="off"
         aria-label="${prompt}" placeholder="${prompt}" value="${esc(state.query)}"></label>
      <button class="menu-primary" data-create-brief="1" ${locked?'disabled':''}>${svg.established}${t('menuNew')}</button>`;
    return `<div class="menu-dismiss"></div><div class="brief-menu" role="dialog" aria-label="${label('切换 Brief','Switch Brief')}">
      ${state.preview ? previewPanel(state.preview) : `<div class="brief-menu-bar">${bar}</div>
      ${state.creating ? '' : `<div class="brief-results">${results()}</div>
      <div class="brief-menu-foot">
        <button data-rename-brief="1" ${!current?'disabled':''}>${svg.edit}${t('menuRename')}</button>
        <button data-export-md="1" title="${esc(t('menuExport'))}" ${!current?'disabled':''}>${svg.download}${label('导出','Export')}</button>
        <button data-toggle-lang="1" title="${esc(t('menuLang'))}">${svg.globe}${label('English','中文')}</button>
      </div>`}`}
    </div>`;
  }
  return state;
}

// Native buttons keep Enter, Space and Tab behavior. Arrows are a shortcut.
export function bindSwitcher(menu, state) {
  const search = menu.querySelector('#briefSearch');
  const name = menu.querySelector('#newBriefName');
  const results = menu.querySelector('.brief-results');
  const back = menu.querySelector('[data-back-brief]');
  const restored = state.restore;
  if (restored && !back && search) {
    const list = results.querySelector('.brief-menu-list');
    list.scrollTop = restored.scroll;
    const row = [...list.querySelectorAll('[data-preview-brief]')].find(el=>el.dataset.previewBrief===restored.id);
    (row || search).focus({preventScroll:true});
    state.restore = null;
  } else (back || name || search).focus({preventScroll:true});
  search?.addEventListener('input', () => {
    state.query = search.value;
    state.limit = batch;
    results.innerHTML = state.results();
  });
  name?.addEventListener('input', () => { state.name = name.value; });
  menu.addEventListener('click', e => {
    const more = e.target.closest('[data-more-briefs]');
    if (!more) return;
    const last = more.previousElementSibling;
    more.insertAdjacentHTML('beforebegin',state.nextPage());
    last.nextElementSibling?.focus();
    if (state.limit>=Number(more.dataset.moreBriefs)) more.remove();
  });
  menu.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    const rows = [...menu.querySelectorAll('[data-preview-brief]:enabled, [data-more-briefs]')];
    const index = rows.indexOf(e.target);
    if (e.key === 'Tab') {
      const controls = menu.querySelectorAll('input, button:enabled, [tabindex="0"]');
      if (e.target === controls[e.shiftKey ? 0 : controls.length-1]) {
        e.preventDefault();
        controls[e.shiftKey ? controls.length-1 : 0].focus();
      }
    } else if (e.key === 'Enter' && (e.target === search || e.target === name)) {
      e.preventDefault();
      (name ? menu.querySelector('[data-submit-brief]') : rows[0])?.click();
    } else if (search && (e.target === search || index >= 0) && ['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      (rows[index + (e.key === 'ArrowDown' ? 1 : -1)] || search).focus();
    }
  });
}
