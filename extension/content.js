(async function () {
  'use strict';
  const Core = globalThis.TgbReaderCore, Parser = globalThis.TgbReaderParser;
  if (!Core || !Parser || document.getElementById('tgr-root')) return;
  const nativeList = document.querySelector('.comment-lists.list-reply');
  if (!nativeList) return;
  let initial;
  try { initial = Parser.parseDocument(document, location.href); }
  catch (error) { console.warn('[淘股吧增强阅读]', error.message); return; }
  const root = document.createElement('section'); root.id = 'tgr-root'; root.setAttribute('aria-label', '淘股吧增强阅读');
  nativeList.before(root);
  const nativePages = [...nativeList.parentElement.querySelectorAll('.comment-nav, .t_page')];
  const originalDisplay = new Map([nativeList, ...nativePages].map(node => [node, [node.style.getPropertyValue('display'), node.style.getPropertyPriority('display')]]));
  const state = { post: initial.post, topicId: initial.topicId, authorId: initial.authorId, authorName: initial.authorName,
    total: initial.total, pages: new Map(), rows: new Map(), relations: new Map(), enabled: false, onlyAuthor: true,
    order: 'desc', query: '', currentPage: initial.page, readerPage: 1, pageSize: 20, fullMode: false,
    branch: null, collapsed: new Set(),
    revealed: new Set(), branchAuthor: true, busy: false, controller: null, error: '', notice: '', progress: '', newCount: 0 };
  const $ = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
  const button = (text, handler, cls = '') => { const node = $('button', cls, text); node.type = 'button'; node.addEventListener('click', handler); return node; };
  function readFragment(html) {
    // Re-sanitize even locally stored HTML. Never attach source handlers/IDs.
    const parsed = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
    return Parser.cleanContent(parsed.body.firstElementChild, document, location.href);
  }
  function getAncestors(id) { return Core.ancestors(id, state.rows, state.relations); }
  function rebuild() {
    state.rows.clear();
    for (const page of [...state.pages.values()].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))) for (const row of page.comments) state.rows.set(row.id, row);
    state.relations = Core.matchRelations([...state.rows.values()]);
  }
  function ingest(page) {
    if (page.post.slug !== state.post.slug || page.authorId !== state.authorId || (state.topicId && page.topicId !== state.topicId)) throw new Error('返回了其他帖子的内容，已停止读取。');
    state.total = Math.max(state.total, page.total);
    state.pages.set(page.page, page); rebuild();
  }
  ingest(initial);
  const cache = globalThis.chrome?.storage?.local;
  const prefix = `tgr-pages-v1:${state.post.slug}:${state.topicId}:`;
  let resumeFull = false;
  async function saveCache(key, value) {
    if (!cache) return;
    try { await cache.set({ [prefix + key]: value }); }
    catch (error) { state.cacheError = '本地缓存写入失败：' + error.message; }
  }
  async function restoreCache() {
    if (!cache) return;
    const keys = Array.from({ length: initial.total }, (_, index) => prefix + (index + 1));
    const saved = await cache.get([...keys, prefix + 'full']);
    resumeFull = saved[prefix + 'full'] === true;
    for (const key of keys) {
      const page = saved[key];
      if (page && page.page !== initial.page && page.authorId === state.authorId && page.topicId === state.topicId) state.pages.set(page.page, page);
    }
    rebuild();
    state.fullMode = resumeFull && completeness();
    if (state.pages.size > 1) state.currentPage = state.order === 'desc' ? Math.max(...state.pages.keys()) : 1;
    await saveCache(initial.page, initial);
  }
  function persist() {
    if (!globalThis.chrome?.storage?.local) return;
    chrome.storage.local.set({ tgrPreferences: { enabled: state.enabled, onlyAuthor: state.onlyAuthor, order: state.order } }).catch(error => { state.notice = `偏好保存失败：${error.message}`; updateStatus(); });
  }
  const toolbar = $('div', 'tgr-toolbar');
  toolbar.append($('strong', 'tgr-label', '增强阅读 ' + (globalThis.chrome?.runtime?.getManifest?.().version || '')));
  const modeButton = button('开启作者阅读', () => toggleMode());
  const authorButton = button('只看作者', () => { state.onlyAuthor = !state.onlyAuthor; state.readerPage = 1; persist(); render(); });
  const orderSelect = $('select'); orderSelect.setAttribute('aria-label', '评论顺序');
  for (const [value, text] of [['desc', '最新在前'], ['asc', '最早在前']]) { const option = $('option', '', text); option.value = value; orderSelect.append(option); }
  orderSelect.onchange = () => { state.order = orderSelect.value; state.readerPage = 1; persist(); if (state.fullMode) render(); else run(async () => { state.currentPage = state.order === 'desc' ? state.total : 1; if (!state.pages.has(state.currentPage)) await readPage(state.currentPage); }); };
  const refreshButton = button('刷新', () => run(refreshLatest));
  const allButton = button('加载全部评论', () => run(state.fullMode && completeness() ? rereadAll : loadAll));
  const stopButton = button('暂停读取', () => state.controller?.abort());
  const search = $('input', 'tgr-search'); search.type = 'search'; search.placeholder = '搜索正文、作者、楼层'; search.setAttribute('aria-label', '搜索评论');
  search.addEventListener('input', () => { state.query = search.value.trim(); state.readerPage = 1; renderFeed(); });
  toolbar.append(modeButton, authorButton, orderSelect, refreshButton, allButton, stopButton, search);
  const status = $('div', 'tgr-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const branchHost = $('section', 'tgr-branch'); branchHost.hidden = true;
  const feed = $('div', 'tgr-comments');
  const footer = $('div', 'tgr-footer');
  root.append(toolbar, status, feed, footer);
  function completeness() { return Array.from({ length: state.total }, (_, i) => i + 1).every(page => state.pages.has(page)); }
  function updateStatus() {
    const authorCount = [...state.rows.values()].filter(row => row.userId === state.authorId).length;
    const missing = [...state.relations.values()].filter(edge => ['unresolved', 'id_unloaded', 'insufficient', 'ambiguous', 'conflict'].includes(edge.status)).length;
    status.textContent = state.error || [state.progress, `已加载 ${state.rows.size} 条 · 作者 ${authorCount} 条 · ${state.pages.size}/${state.total} 页`,
      completeness() ? '全部页已读取（非冻结快照）' : '尚未读完整帖', `${missing} 条引用待定位或有歧义`, state.newCount ? `本次发现 ${state.newCount} 条作者新回复` : '', state.notice, state.cacheError].filter(Boolean).join('；');
    status.classList.toggle('tgr-error', Boolean(state.error));
    for (const node of [authorButton, orderSelect, refreshButton, allButton, search]) node.hidden = !state.enabled;
    for (const node of [refreshButton, allButton, orderSelect, authorButton]) node.disabled = state.busy;
    allButton.textContent = state.fullMode && completeness() ? '重新读取全部评论' : '加载全部评论';

    stopButton.hidden = !state.busy;
    modeButton.textContent = state.enabled ? '切回原版' : '开启作者阅读';
    modeButton.className = state.enabled ? '' : 'tgr-primary';
    authorButton.textContent = state.onlyAuthor ? '只看作者 ✓' : '全部评论'; authorButton.classList.toggle('tgr-active', state.onlyAuthor);
    orderSelect.value = state.order;
    feed.hidden = footer.hidden = !state.enabled; branchHost.hidden = !state.enabled || !state.branch;
  }
  function restoreNative() {
    document.documentElement.classList.remove('tgr-enhanced');
    for (const [node, [value, priority]] of originalDisplay) value ? node.style.setProperty('display', value, priority) : node.style.removeProperty('display');
  }
  function setNativeHidden() { document.documentElement.classList.add('tgr-enhanced'); for (const node of originalDisplay.keys()) node.style.setProperty('display', 'none', 'important'); }
  function toggleMode() {
    state.enabled = !state.enabled; persist();
    if (!state.enabled) { state.controller?.abort(); restoreNative(); updateStatus(); }
    else { setNativeHidden(); render(); if (resumeFull) run(resumeCachedThread); else if (state.pages.size === 1 || !state.pages.has(state.total)) run(refreshLatest); }
  }
  async function readPage(number) {
    const url = Core.pageURL(state.post, number);
    state.progress = `正在加载评论（${state.pages.size}/${state.total} 页）`; updateStatus();
    const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([state.controller.signal, AbortSignal.timeout(20000)]) : state.controller.signal;
    const response = await fetch(url, { method: 'GET', credentials: 'include', signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`第 ${number} 页读取失败（HTTP ${response.status}），已暂停，可稍后再试。`);
    if (new URL(response.url).origin !== location.origin || !Core.parsePostURL(response.url)) throw new Error('网站跳转到登录或验证页面，已停止读取。');
    const text = await response.text();
    const page = Parser.parseDocument(new DOMParser().parseFromString(text, 'text/html'), response.url);
    if (page.page !== number) throw new Error(`请求第 ${number} 页，却收到第 ${page.page} 页，未计入加载结果。`);
    ingest(page); await saveCache(number, page); updateStatus(); return page;
  }
  let requestedTrace = null;
  async function run(task) {
    if (state.busy || !state.enabled) return;
    state.busy = true; state.error = ''; state.notice = ''; state.controller = new AbortController();
    // A slow request is cancelled, never retried in an unbounded loop.
    updateStatus();
    try { await task(); }
    catch (error) { if (error.name === 'AbortError') state.notice = '本次读取已暂停；已取得内容保留。'; else state.error = error.message; }
    finally { state.progress = ''; state.busy = false; state.controller = null; render(); if (requestedTrace) startTrace(); }
  }
  async function refreshLatest() {
    const previousIds = new Set(state.rows.keys()); const hadLatest = state.pages.has(state.total);
    // The first page refreshes the authoritative page count; last page changes
    // as new replies arrive, so do not trust an old tab's total.
    await readPage(1);
    if (state.total > 1) await readPage(state.total);
    state.currentPage = state.order === 'desc' ? state.total : 1; state.readerPage = 1;
    if (!completeness()) state.fullMode = false;
    state.newCount = hadLatest ? [...state.rows.values()].filter(row => row.userId === state.authorId && !previousIds.has(row.id)).length : 0;
    state.notice = state.fullMode ? '最新内容已刷新。' : '按原站每页50条翻页；只看作者时本页可能较少。';
  }
  async function resumeCachedThread() {
    // Refresh the old tail as well: it may have filled before a new page appeared.
    const oldTail = Math.max(1, ...Array.from(state.pages.values(), page => page.page === initial.page ? 1 : page.total).filter(n => n <= initial.total));
    if (oldTail !== initial.page && oldTail !== state.total) await readPage(oldTail);
    if (initial.page !== state.total) await readPage(state.total);
    await fillMissing();
  }
  async function loadAll() {
    await readPage(1);
    await fillMissing();
  }
  async function rereadAll() {
    await readPage(1);
    const queue = Array.from({ length: state.total - 1 }, (_, index) => index + 2);
    await fillMissing(queue, true);
  }
  async function fillMissing(queue = Core.olderPages(state.total, new Set(state.pages.keys()), state.total), rereading = false) {
    let finished = 1;
    let cursor = 0;
    async function worker() {
      try { while (cursor < queue.length) { if (state.controller.signal.aborted) throw new DOMException('Aborted', 'AbortError'); const page = queue[cursor++]; await readPage(page);
        if (rereading) { state.progress = `重新读取 ${++finished}/${queue.length + 1} 页`; updateStatus(); } } }
      catch (error) { state.controller.abort(); throw error; }
    }
    const results = await Promise.allSettled(Array.from({ length: Math.min(3, queue.length) }, worker));
    const failure = results.find(result => result.status === 'rejected' && result.reason.name !== 'AbortError') || results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    state.fullMode = completeness(); if (!rereading) state.readerPage = 1;
    if (state.fullMode) { resumeFull = true; await saveCache('full', true); }
    state.notice = state.fullMode ? '整帖已加载，可按20条一页阅读作者回复，并搜索全部评论。' : '加载期间帖子新增了分页，再点一次即可补全。';
  }
  async function turnPage(direction) {
    if (state.busy) return;
    if (state.fullMode || state.query) { state.readerPage += direction; renderFeed(); root.scrollIntoView({ block: 'start' }); return; }
    const page = state.currentPage + (state.order === 'desc' ? -direction : direction);
    if (page < 1 || page > state.total) return;
    await run(async () => { if (!state.pages.has(page)) await readPage(page); state.currentPage = page; });
    root.scrollIntoView({ block: 'start' });
  }
  function filterRows() {
    const query = state.query.toLocaleLowerCase();
    const source = !state.fullMode && !query ? state.pages.get(state.currentPage)?.comments || [] : [...state.rows.values()];
    return source.filter(row => query ? `${row.canonical} ${row.author} ${row.floor}`.toLocaleLowerCase().includes(query) : !state.onlyAuthor || row.userId === state.authorId)
      .sort((a, b) => state.order === 'desc' ? b.floor - a.floor : a.floor - b.floor);
  }
  function label(row) { return ({ id_unloaded: '原文未加载', ambiguous: '回复对象有歧义', unresolved: '回复对象未确认', insufficient: '引用线索不足', conflict: '关系冲突' })[state.relations.get(row.id)?.status] || ''; }
  function sourceLink(row, text) { const node = $('a', 'tgr-floor', text || row.floorLabel || `第${row.floor}楼`); node.href = `${state.post.origin}/a/${state.post.slug}/${row.id}#${row.id}`; node.target = '_blank'; node.rel = 'noopener noreferrer'; node.title = `打开原站${row.floorLabel || `第${row.floor}楼`}`; return node; }
  function nativeControl(row, action) {
    const prefix = action === 'like' ? 'AddUseful(' : 'getBody(';
    return [...nativeList.querySelectorAll('a[data-reply-id][onclick]')].find(node => node.dataset.replyId === row.id && node.getAttribute('onclick').startsWith(prefix));
  }
  function interaction(row, action) {
    const control = nativeControl(row, action);
    const caption = action === 'like' ? `赞 ${Number.isFinite(row.likes) ? row.likes : 0}` : '回复';
    if (!control) { const link = sourceLink(row, caption); link.className = 'tgr-interaction'; link.title = `打开${row.floorLabel || `第${row.floor}楼`}，使用原站${action === 'like' ? '点赞' : '回复'}控件`; return link; }
    const node = button(caption, () => {
      if (action === 'reply') {
        state.enabled = false; state.controller?.abort(); restoreNative(); updateStatus();
        control.scrollIntoView({ block: 'center' });
        control.click(); // Only opens the site's composer/quote target. Never submits.
        return;
      }
      const block = control.closest('.comment-data');
      const observer = new MutationObserver(() => {
        const count = Number(block.querySelector(`[id="span_${row.id}"]`)?.textContent.match(/\d+/)?.[0]);
        if (Number.isFinite(count)) { row.likes = count; node.textContent = `赞 ${count}`; }
      });
      observer.observe(block, { subtree: true, childList: true, characterData: true, attributes: true });
      setTimeout(() => observer.disconnect(), 8000);
      control.click(); // Keep native login checks, rate limits and result handling.
    }, 'tgr-interaction');
    node.title = `使用原站${action === 'like' ? '点赞' : '回复'}控件 · ${row.floorLabel || `第${row.floor}楼`}`;
    return node;
  }
  function metadata(row) {
    const meta = $('div', 'tgr-meta'); meta.append($('time', '', row.time), sourceLink(row), interaction(row, 'like'), interaction(row, 'reply')); return meta;
  }
  function rowBody(row) { const body = $('div', 'comment-data-text'); body.append(readFragment(row.html)); return body; }
  function message(row, list = false) {
    const wrapper = $('div', 'tgr-message');
    if (row.avatar) { const avatar = $('img', 'tgr-avatar'); avatar.src = row.avatar; avatar.alt = ''; avatar.loading = 'lazy'; avatar.addEventListener('error', () => { avatar.hidden = true; }); wrapper.append(avatar); }
    const main = $('div', 'tgr-message-main'), line = $('div', 'tgr-message-line');
    const name = $('a', 'tgr-name', row.author); name.href = `${state.post.origin}/blog/${row.userId}`; name.target = '_blank'; name.rel = 'noopener noreferrer';
    line.append(name); if (!row.quote) line.append($('span', 'tgr-op', '楼主'));
    if (list) {
      line.className = 'tgr-byline';
      main.append(line, rowBody(row));
    } else {
      line.append($('span', 'tgr-colon', '：'), rowBody(row));
      main.append(line);
    }
    wrapper.append(main);
    return { wrapper, main, line };
  }
  function comment(row) {
    const article = $('article', 'comment-data'); article.dataset.tgrId = row.id;
    const view = message(row, true);
    if (row.quote) { const quote = $('div', 'tgr-quote'); const preview = $('div', 'tgr-quote-preview', `回复 ${row.quote.author}：${row.quote.text}`); quote.append(preview); view.main.append(quote); }
    const actions = metadata(row);
    view.line.append(actions.querySelector("time"), actions.querySelector(".tgr-floor"));
    actions.append(button(state.branch === row.id ? '收起对话树' : '查看对话树', event => {
        const trigger = event.currentTarget;
        const before = trigger.getBoundingClientRect().top;
        const previous = feed.querySelector('.tgr-tree-entry[aria-expanded="true"]');
        if (previous) { previous.textContent = '查看对话树'; previous.setAttribute('aria-expanded', 'false'); }
        state.branch = state.branch === row.id ? null : row.id;
        state.branchAuthor = true;
        state.revealed.clear();
        state.collapsed.clear();
        if (state.branch) {
          article.append(branchHost);
          trigger.textContent = '收起对话树';
          trigger.setAttribute('aria-expanded', 'true');
        }
        renderBranch();
        const delta = trigger.getBoundingClientRect().top - before;
        if (delta) window.scrollBy(0, delta);
        requestedTrace = state.branch;
        startTrace();
      }, 'tgr-link tgr-tree-entry'));
    actions.lastElementChild.setAttribute('aria-expanded', String(state.branch === row.id));
    if (label(row)) actions.append($('span', 'tgr-warning', label(row)));
    view.main.append(actions); article.append(view.wrapper); if (state.branch === row.id) article.append(branchHost); return article;
  }
  function preservePosition(fn) {
    const anchor = [...feed.querySelectorAll('[data-tgr-id]')].find(node => node.getBoundingClientRect().bottom > 80);
    const id = anchor?.dataset.tgrId, top = anchor?.getBoundingClientRect().top;
    fn();
    const next = id && [...feed.querySelectorAll('[data-tgr-id]')].find(node => node.dataset.tgrId === id);
    if (next && top !== undefined) window.scrollBy(0, next.getBoundingClientRect().top - top);
  }
  function renderFeed() {
    if (!state.enabled) return;
    preservePosition(() => {
      const rows = filterRows();
      const localPaging = state.fullMode || Boolean(state.query);
      const count = Math.max(1, Math.ceil(rows.length / state.pageSize));
      state.readerPage = Math.max(1, Math.min(count, state.readerPage));
      const start = localPaging ? (state.readerPage - 1) * state.pageSize : 0;
      feed.replaceChildren(...(localPaging ? rows.slice(start, start + state.pageSize) : rows).map(comment));
      footer.replaceChildren();
      if (!rows.length) feed.append($('div', 'tgr-empty', state.query ? '已加载内容中没有匹配结果；加载全部评论后可搜索整帖。' : `本页没有${state.onlyAuthor ? '作者' : ''}回复，可点下一页，或加载全部评论。`));
      const current = localPaging ? state.readerPage : state.order === 'desc' ? state.total - state.currentPage + 1 : state.currentPage;
      const total = localPaging ? count : state.total;
      const prev = button('上一页', () => turnPage(-1)); prev.disabled = state.busy || current <= 1;
      const next = button('下一页', () => turnPage(1)); next.disabled = state.busy || current >= total;
      footer.append(prev, $('span', 'tgr-page-number', `第 ${current} / ${total} 页`), next);
      footer.append($('small', 'tgr-page-help', localPaging ? '每页20条 · 搜索和上下文以已加载内容为准' : '每页对应原站50条评论 · 只看作者时条数较少'));
    });
  }
  function branchChildren() { const map = new Map(); for (const row of state.rows.values()) { const parent = state.relations.get(row.id)?.parent; if (parent) map.set(parent, [...(map.get(parent) || []), row]); } for (const values of map.values()) values.sort((a, b) => a.floor - b.floor); return map; }
  function locateBranch(id) {
    const node = branchHost.querySelector(`[data-branch-id="${id}"] > .tgr-message`);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: 'center' });
  }
  function earlierMissingPage(id) {
    const top = getAncestors(id)[0] || state.rows.get(id);
    if (!top?.quote || !['unresolved', 'id_unloaded'].includes(state.relations.get(top.id)?.status)) return 0;
    const source = [...state.pages.values()].find(page => page.comments.some(row => row.id === top.id));
    for (let n = (source?.page || 1) - 1; n > 0; n--) if (!state.pages.has(n)) return n;
    return 0;
  }
  function startTrace() {
    if (state.busy) return;
    const id = requestedTrace;
    requestedTrace = null;
    if (!id || state.branch !== id || !state.enabled || !earlierMissingPage(id)) return;
    run(async () => {
      while (state.branch === id && state.enabled) {
        const page = earlierMissingPage(id);
        if (!page) break;
        await readPage(page);
        if (state.branch === id) renderBranch();
      }
    });
  }
  function renderBranch() {
    const current = state.rows.get(state.branch);
    branchHost.hidden = !state.enabled || !current;
    if (branchHost.hidden) return;
    const rootRow = getAncestors(current.id)[0] || current;
    const children = branchChildren();
    // A reader reply is visible when it leads to an author reply or the entry floor.
    const relevant = new Set();
    let total = 0;
    function mark(row) {
      total++;
      let keep = row.id === current.id || state.revealed.has(row.id) || row.userId === state.authorId;
      for (const child of children.get(row.id) || []) {
        if (mark(child)) keep = true;
      }
      if (keep) relevant.add(row.id);
      return keep;
    }
    mark(rootRow);
    const header = $('div', 'tgr-branch-head');
    header.append($('strong', '', '对话树'), button('回到当前楼层', () => reveal(current)));
    if (total > relevant.size) {
      const hidden = total - relevant.size;
      header.append(button(state.branchAuthor ? `全部展开（另有 ${hidden} 条）` : '只看作者相关', () => {
        state.branchAuthor = !state.branchAuthor;
        state.revealed.clear();
        state.collapsed.clear();
        renderBranch();
      }));
    }
    function reveal(row) {
      for (const parent of getAncestors(row.id)) state.collapsed.delete(parent.id);
      renderBranch();
      locateBranch(row.id);
    }
    const pending = [...(children.get(current.id) || [])];
    let nextAuthor;
    while (pending.length) {
      const row = pending.pop();
      if (row.userId === state.authorId && (!nextAuthor || row.floor < nextAuthor.floor)) nextAuthor = row;
      for (const child of children.get(row.id) || []) pending.push(child);
    }
    if (nextAuthor) header.append(button('跳到作者下次回复', () => reveal(nextAuthor)));
    header.append(button('收起对话树', () => {
      const entry = branchHost.parentElement.querySelector('.tgr-tree-entry');
      entry.click();
      entry.focus({ preventScroll: true });
      if (entry.getBoundingClientRect().top < 0) entry.scrollIntoView({ block: 'center' });
    }));
    branchHost.replaceChildren(header);
    if (!completeness()) branchHost.append($('small', '', '当前仅显示已加载页中的回复。顶部可加载全部评论。'));
    if (rootRow.quote) {
      const snapshot = $('blockquote', 'tgr-quote', rootRow.quote.author + ' · 引用快照（尚未定位一级评论）');
      snapshot.append(readFragment(rootRow.quote.html));
      branchHost.append(snapshot);
    }
    function tree(row) {
      const node = $('div', 'tgr-node');
      node.dataset.branchId = row.id;
      const view = message(row);
      view.wrapper.tabIndex = -1;
      const meta = metadata(row);
      if (row.id === current.id) meta.append($('strong', 'tgr-current', '当前发言'));
      const direct = children.get(row.id) || [];
      const hiddenReplies = state.branchAuthor ? direct.filter(child => !relevant.has(child.id)).length : 0;
      if (hiddenReplies) meta.append(button(`显示此楼隐藏的 ${hiddenReplies} 条直接回复`, () => {
        for (const child of direct) state.revealed.add(child.id);
        state.collapsed.delete(row.id);
        renderBranch();
      }, 'tgr-link'));
      if (label(row)) meta.append($('span', 'tgr-warning', label(row)));
      view.main.append(meta);
      node.append(view.wrapper);
      const kids = (children.get(row.id) || []).filter(child => !state.branchAuthor || relevant.has(child.id));
      if (kids?.length) {
        const collapsed = state.collapsed.has(row.id);
        const toggle = button(collapsed ? '+' : '−', () => {
          if (collapsed) state.collapsed.delete(row.id);
          else state.collapsed.add(row.id);
          renderBranch();
          branchHost.querySelector(`[data-branch-id="${row.id}"] > button`).focus({ preventScroll: true });
        }, 'tgr-node-toggle');
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('aria-label', (collapsed ? '展开' : '收起') + kids.length + '条直接回复');
        node.append(toggle);
        if (!collapsed) {
          const group = $('div', 'tgr-children');
          for (const child of kids) group.append(tree(child));
          node.append(group);
        }
      }
      return node;
    }
    branchHost.append(tree(rootRow));
  }
  function render() { updateStatus(); renderFeed(); renderBranch(); }
  let preferences;
  try { preferences = globalThis.chrome?.storage?.local ? (await chrome.storage.local.get('tgrPreferences')).tgrPreferences : null; }
  catch (error) { state.notice = `偏好读取失败：${error.message}`; }
  state.onlyAuthor = preferences?.onlyAuthor !== false; state.order = preferences?.order === 'asc' ? 'asc' : 'desc';
  try { await restoreCache(); } catch (error) { state.cacheError = `缓存读取失败：${error.message}`; }
  render();
  // Default is enhanced author reading; original mode is always reversible.
  if (preferences?.enabled !== false) toggleMode();
})();
