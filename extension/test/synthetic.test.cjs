const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Core = require('../core.js');
globalThis.TgbReaderCore = Core;
const Parser = require('../parser.js');
const { AUTHOR_ID, AUTHOR_NAME, TOPIC_ID, TIMESTAMP, LIKED_FLOOR, SEARCH_FLOOR, replyId, bodyText, latestText, documentHTML } = require('./synthetic/pc-page.cjs');

const site = 'https://www.tgb.cn';
const slug = 'SyntheticReaderTest';
const post = { origin: site, slug };
const pageURL = page => Core.pageURL(post, page);
const readScript = filename => fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
const scripts = ['core.js', 'parser.js', 'content.js'].map(readScript);

function row(id, floor, text = '合成留言', quote = null) {
  return { id, floor, userId: AUTHOR_ID, author: AUTHOR_NAME, time: TIMESTAMP, canonical: text, quote };
}

function browser(t, page, total, options) {
  const dom = new JSDOM(documentHTML(page, total, options), { url: pageURL(page), runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.scrollBy = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  return dom;
}

function startReader(w) {
  for (const script of scripts) w.eval(script);
}

function button(root, text) {
  return [...root.querySelectorAll('button')].find(candidate => candidate.textContent === text);
}

function reader(w) { return w.document.getElementById('tgr-root'); }

async function idleRounds(count = 12) {
  for (let round = 0; round < count; round++) await new Promise(resolve => setImmediate(resolve));
}

function requestedPage(url) {
  return Number(new URL(url).pathname.match(/-(\d+)$/)?.[1] || 1);
}

test('only recognized post URLs become normal GET pagination URLs', () => {
  const selected = Core.parsePostURL(site + '/a/' + slug + '/' + replyId(1) + '#' + replyId(1));
  assert.equal(Core.pageURL(selected, 46), site + '/a/' + slug + '-46?type=Z');
  assert.equal(Core.parsePostURL('https://untrusted.example.invalid/a/' + slug), null);
  assert.equal(Core.parsePostURL(site + '/topic/addReply'), null);
  assert.throws(() => Core.pageURL(selected, 0), /无效页码/);
});

test('a synthetic PC page yields all 50 comments and preserves original fields', t => {
  const dom = new JSDOM(documentHTML(50, 51));
  t.after(() => dom.window.close());
  const data = Parser.parseDocument(dom.window.document, pageURL(50));
  assert.equal(data.comments.length, 50);
  assert.equal(data.page, 50);
  assert.equal(data.total, 51);
  assert.equal(data.authorId, AUTHOR_ID);
  assert.equal(data.authorName, AUTHOR_NAME);
  assert.equal(data.topicId, TOPIC_ID);
  const first = data.comments[0];
  assert.equal(first.floor, 2451);
  assert.equal(first.id, replyId(2451));
  assert.equal(first.time, TIMESTAMP);
  assert.equal(first.canonical, bodyText(2451));
  assert.equal(data.comments.find(entry => entry.id === replyId(LIKED_FLOOR)).likes, 64);
  assert.doesNotMatch(first.html, /onclick/);
});

test('the first page keeps the sofa, bench, and floor labels', t => {
  const dom = new JSDOM(documentHTML(1, 51));
  t.after(() => dom.window.close());
  const data = Parser.parseDocument(dom.window.document, pageURL(1));
  assert.equal(data.comments.length, 50);
  assert.deepEqual(data.comments.slice(0, 3).map(entry => entry.floor), [1, 2, 3]);
  assert.deepEqual(data.comments.slice(0, 3).map(entry => entry.floorLabel), ['沙发', '板凳', '地板']);
});

test('emoji is canonicalized at its original position and matches the quoted form', t => {
  const dom = new JSDOM('<div id="body">合成符号前<img src="https://assets.example.invalid/images/face/018.png">合成符号后</div>');
  t.after(() => dom.window.close());
  const canonical = Parser.canonical(dom.window.document.getElementById('body'), site);
  const quoted = '合成符号前[流血]合成符号后';
  assert.equal(canonical, quoted + '\n');
  const parent = row('parent', 1, canonical);
  const child = row('child', 2, '示例回复', { userId: parent.userId, time: parent.time, canonical: quoted });
  assert.deepEqual(Core.matchRelations([parent, child]).get(child.id), { parent: parent.id, status: 'quote_match' });
});

test('same-minute repeated text stays ambiguous and new data can downgrade a previous match', () => {
  const parent = row('parent', 1);
  const duplicate = row('duplicate', 2);
  const child = row('child', 3, '示例回复', { userId: parent.userId, time: parent.time, canonical: parent.canonical });
  assert.equal(Core.matchRelations([parent, child]).get(child.id).parent, parent.id);
  assert.deepEqual(Core.matchRelations([parent, duplicate, child]).get(child.id), { parent: null, status: 'ambiguous' });
});

test('numbered unloaded references retain placeholders and unrelated comments stay separate', () => {
  const child = row('child', 3, '示例回复', { id: replyId(2) });
  assert.deepEqual(Core.matchRelations([child]).get(child.id), { parent: replyId(2), status: 'id_unloaded' });
  assert.equal(Core.matchRelations([row('one', 1), row('two', 2)]).get('two').parent, null);
});

test('HTML sanitizer preserves lazy images and safe links while removing executable markup', t => {
  const image = 'https://assets.example.invalid/synthetic-image.jpg';
  const link = 'https://docs.example.invalid/synthetic-page';
  const dom = new JSDOM(
    '<div id="body"><script>void(0)</script><img data-original="' + image + '" onerror="void(0)">' +
    '<a href="javascript:void(0)" onclick="void(0)">示例正文</a><a href="' + link + '">示例链接</a>' +
    '<iframe src="https://untrusted.example.invalid"></iframe><svg onload="void(0)"></svg></div>'
  );
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  const output = doc.createElement('div');
  output.append(Parser.cleanContent(doc.getElementById('body'), doc, site));
  assert.equal(output.querySelector('img').src, image);
  assert.equal(output.querySelector('img').loading, 'lazy');
  const [unsafe, safe] = output.querySelectorAll('a');
  assert.equal(unsafe.hasAttribute('href'), false);
  assert.equal(safe.href, link);
  assert.equal(safe.rel, 'noopener noreferrer');
  assert.doesNotMatch(output.innerHTML, /script|iframe|svg|onerror|onclick|onload/);
});

test('login or validation pages cause parsing to stop', t => {
  const dom = new JSDOM('<html><body>请登录或验证</body></html>');
  t.after(() => dom.window.close());
  assert.throws(() => Parser.parseDocument(dom.window.document, pageURL(1)), /登录或验证/);
});

test('older-page planning fills holes, skips cached pages and stops at page 1', () => {
  assert.deepEqual(Core.olderPages(10, new Set([1, 5, 10]), 5), [9, 8, 7, 6, 4]);
  assert.deepEqual(Core.olderPages(2, new Set([1, 2]), 5), []);
});

test('the content script mounts inside the native page and restores the original list', async t => {
  const { window: w } = browser(t, 50, 51);
  w.chrome = { storage: { local: { get: async () => ({ tgrPreferences: { enabled: false } }), set: async () => {} } } };
  let requests = 0;
  w.fetch = async () => {
    requests++;
    throw new Error('offline fixture');
  };

  const original = w.document.querySelector('.comment-lists.list-reply');
  const html = original.innerHTML;
  startReader(w);
  await idleRounds();

  const mount = reader(w);
  assert.ok(mount);
  assert.equal(mount.nextElementSibling, original);
  assert.equal(original.innerHTML, html);
  const toggle = button(mount, '开启作者阅读');
  toggle.click();
  await idleRounds();
  assert.equal(requests, 1);
  assert.equal(original.style.display, 'none');
  assert.equal(mount.querySelector('.comment-data-text').textContent, bodyText(2499));
  const search = mount.querySelector('input[type=search]');
  search.value = String(SEARCH_FLOOR);
  search.dispatchEvent(new w.Event('input'));
  assert.equal(mount.querySelectorAll('.tgr-comments > article').length, 1);
  assert.equal(mount.querySelector('.tgr-comments .comment-data-text').textContent, bodyText(SEARCH_FLOOR));
  assert.equal(mount.querySelector('.tgr-context'), null);
  assert.ok(mount.querySelector('.tgr-tree-entry'));
  toggle.click();
  assert.equal(original.style.display, '');
  assert.equal(original.innerHTML, html);
});

test('latest refresh reads normal credentialed GET pages, renders author results and restores native sorting', async t => {
  const total = 51;
  const { window: w } = browser(t, 50, 50, { sorting: true });
  const calls = [];
  w.fetch = async (url, options) => {
    calls.push([url, options]);
    const page = requestedPage(url);
    return { ok: true, url, text: async () => documentHTML(page, total, { latest: page === total }) };
  };
  startReader(w);
  await idleRounds();

  assert.deepEqual(calls.map(([url]) => url), [pageURL(1), pageURL(total)]);
  assert.ok(calls.every(([, options]) => options.method === 'GET' && options.credentials === 'include'));
  assert.ok(!calls.some(([url]) => /addReply|lookUser/.test(url)));
  const mount = reader(w);
  assert.equal(mount.querySelector('.tgr-comments .comment-data-text').textContent, latestText((total - 1) * 50 + 5));
  const sorting = w.document.querySelector('.comment-nav');
  assert.equal(sorting.style.display, 'none');
  button(mount, '切回原版').click();
  assert.equal(sorting.style.display, 'flex');
  assert.equal(sorting.style.getPropertyPriority('display'), 'important');
});

test('a missing required field rejects the whole source page', t => {
  const dom = new JSDOM(documentHTML(50, 51));
  t.after(() => dom.window.close());
  dom.window.document.querySelector('.comment-data-text').removeAttribute('id');
  assert.throws(() => Parser.parseDocument(dom.window.document, pageURL(50)), /字段不完整/);
});

test('like and reply activate the native control for the same floor and reply restores native mode without submitting', async t => {
  const { window: w } = browser(t, 50, 51);
  w.fetch = async () => { throw new Error('offline fixture'); };
  const native = w.document.querySelector('.comment-lists.list-reply');
  const clicks = [];
  let submissions = 0;
  native.addEventListener('click', event => {
    const { replyId: id, usefulNum } = event.target.dataset;
    if (id) clicks.push([id, usefulNum === undefined ? 'reply' : 'like']);
  });
  w.document.addEventListener('submit', event => {
    submissions++;
    event.preventDefault();
  });
  startReader(w);
  await idleRounds();

  const id = replyId(LIKED_FLOOR);
  const article = w.document.querySelector('[data-tgr-id="' + id + '"]');
  button(article, '赞 64').click();
  assert.deepEqual(clicks, [[id, 'like']]);
  button(article, '回复').click();
  assert.deepEqual(clicks, [[id, 'like'], [id, 'reply']]);
  assert.equal(submissions, 0);
  assert.equal(native.style.display, '');
  assert.equal(w.document.documentElement.classList.contains('tgr-enhanced'), false);
});

test('normal paging reads one source page and load-all fills gaps with at most three workers before local paging', async t => {
  const { window: w } = browser(t, 7, 7);
  const calls = [];
  let active = 0;
  let peak = 0;
  w.fetch = async url => {
    const page = requestedPage(url);
    calls.push(page);
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return { ok: true, url, text: async () => documentHTML(page, 7) };
  };
  startReader(w);
  await idleRounds();
  const root = reader(w);

  assert.equal(root.querySelector('.tgr-comments .comment-data-text').textContent, bodyText(348));
  const beforeNext = calls.length;
  button(root, '下一页').click();
  await idleRounds();
  assert.deepEqual(calls.slice(beforeNext), [6]);
  assert.equal(root.querySelector('.tgr-comments .comment-data-text').textContent, bodyText(300));
  const reads = calls.length;
  button(root, '上一页').click();
  await idleRounds();
  assert.equal(calls.length, reads);
  button(root, '加载全部评论').click();
  await idleRounds(20);
  assert.ok(peak > 1 && peak <= 3);
  assert.ok([1, 2, 3, 4, 5, 6, 7].every(page => calls.includes(page)));
  assert.equal(root.querySelectorAll('.tgr-comments > article').length, 20);
  assert.match(root.querySelector('.tgr-status').textContent, /全部页已读取/);
  const allReads = calls.length;
  button(root, '下一页').click();
  await idleRounds();
  assert.equal(calls.length, allReads);
  assert.match(root.querySelector('.tgr-page-number').textContent, /2 \/ 6/);
});

test('load-all stops on HTTP failure, preserves loaded data and never claims a complete thread', async t => {
  const { window: w } = browser(t, 7, 7);
  w.fetch = async url => {
    const page = requestedPage(url);
    return { ok: page !== 4, status: page === 4 ? 429 : 200, url, text: async () => documentHTML(page, 7) };
  };
  startReader(w);
  await idleRounds();
  const root = reader(w);

  button(root, '加载全部评论').click();
  await idleRounds(20);
  const status = root.querySelector('.tgr-status').textContent;
  assert.match(status, /429/);
  assert.doesNotMatch(status, /全部页已读取/);
  assert.ok(root.querySelectorAll('.tgr-comments > article').length > 0);
  assert.equal(button(root, '加载全部评论').disabled, false);
});

test('inline trees stay on the clicked floor and a reopened thread reuses cached pages', async t => {
  const saved = {};
  async function open(page) {
    const dom = browser(t, page, 3);
    const w = dom.window;
    const reads = [];
    w.HTMLElement.prototype.scrollIntoView = () => { throw new Error('unexpected navigation'); };
    w.chrome = { storage: { local: {
      get: async keys => Object.fromEntries([].concat(keys).map(key => [key, saved[key]])),
      set: async values => Object.assign(saved, values)
    } } };
    w.fetch = async url => {
      const requested = requestedPage(url);
      reads.push(requested);
      return { ok: true, url, text: async () => documentHTML(requested, 3) };
    };
    startReader(w);
    await idleRounds();
    return { dom, reads, root: reader(w) };
  }

  const first = await open(1);
  button(first.root, '加载全部评论').click();
  await idleRounds();
  first.dom.window.close();

  const second = await open(1);
  assert.deepEqual(second.reads, [3]);
  assert.equal(second.root.querySelectorAll('.tgr-comments > article').length, 20);
  const entry = second.root.querySelectorAll('.tgr-tree-entry')[8];
  entry.click();
  const clicked = entry.closest('article');
  const tree = clicked.querySelector('.tgr-branch');
  assert.ok(tree && !tree.hidden);
  assert.equal(tree.querySelector('.tgr-node').dataset.branchId, clicked.dataset.tgrId);
  assert.equal(tree.querySelector('.tgr-op').textContent, '楼主');
  entry.click();
  assert.ok(tree.hidden);
  second.reads.length = 0;
  button(second.root, '重新读取全部评论').click();
  await idleRounds();
  assert.deepEqual(second.reads.sort(), [1, 2, 3]);
});

test('image-only quotes match the same TGB upload across size variants', () => {
  const syntheticImage = '[图片:https://image.tgb.cn/img/synthetic/fixture-one.png_760w.png]';
  const parent = row('parent', 10, syntheticImage);
  const quote = { userId: parent.userId, time: parent.time, canonical: syntheticImage.replace('760w', 'max') };
  const reply = row('reply', 11, '收到示例图片', quote);
  assert.equal(Core.matchRelations([parent, reply]).get(reply.id).parent, parent.id);
  quote.canonical = quote.canonical.replace('fixture-one', 'fixture-two');
  assert.equal(Core.matchRelations([parent, reply]).get(reply.id).parent, null);
});

test('a PC image placeholder resolves only to a unique matching post', () => {
  const parent = row('parent', 10, '[图片:https://image.tgb.cn/img/synthetic/fixture-three.jpg_760w.png]');
  const reply = row('reply', 13, '收到示例图片', { time: parent.time, userId: parent.userId, canonical: '［图片］' });
  assert.equal(Core.matchRelations([parent, reply]).get(reply.id).parent, parent.id);
  const duplicate = { ...parent, id: 'duplicate', floor: 11 };
  assert.equal(Core.matchRelations([parent, duplicate, reply]).get(reply.id).status, 'ambiguous');
});
