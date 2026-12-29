(function (root) {
  'use strict';
  const normalize = text => String(text || '').normalize('NFC').replace(/\s+/gu, '');
  // TGB serves one upload as e.g. name.jpg_max.png and name.jpg_760w.png.
  function quoteKey(value) {
    return normalize(value).replace(/(\[图片:https:\/\/image\.tgb\.cn\/img\/[^\]\s?#]+\.(?:png|jpe?g|gif|webp))_(?:max|\d+w)\.(?:png|jpe?g|webp)(?=\])/gi, '$1');
  }
  function parsePostURL(value) {
    const url = new URL(value);
    const match = url.pathname.match(/^\/a\/([A-Za-z0-9]+)(?:-(\d+))?(?:\/(\d+))?\/?$/);
    if (!match || !['www.tgb.cn', 'tgb.cn', '127.0.0.1', 'localhost'].includes(url.hostname)) return null;
    return { slug: match[1], page: Number(match[2] || 1), origin: url.origin };
  }
  function pageURL(post, page) {
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('无效页码');
    return `${post.origin}/a/${post.slug}${page === 1 ? '' : `-${page}`}?type=Z`;
  }
  function matchRelations(rows) {
    const map = new Map(rows.map(row => [row.id, row]));
    const index = new Map();
    for (const row of rows) {
      const key = `${row.userId}|${row.time}|${quoteKey(row.canonical)}`;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(row);
    }
    // PC quotes replace uploaded images with the literal full-width marker.
    const placeholders = new Map();
    for (const row of rows) {
      const text = normalize(row.canonical);
      const snapshot = text.replace(/\[图片:https:\/\/image\.tgb\.cn\/img\/[^\]]+\]/g, '［图片］');
      if (!snapshot.includes('［图片］')) continue;
      const key = `${row.userId}|${row.time}|${snapshot}`;
      if (!placeholders.has(key)) placeholders.set(key, []);
      placeholders.get(key).push(row);
    }
    const result = new Map();
    for (const row of rows) {
      const q = row.quote;
      let edge = { parent: null, status: 'root_default' };
      if (q?.id) {
        const parent = map.get(q.id);
        edge = { parent: q.id, status: parent ? 'id_confirmed' : 'id_unloaded' };
        if (parent && (parent.floor >= row.floor || parent.id === row.id)) edge = { parent: null, status: 'conflict' };
      } else if (q) {
        const text = quoteKey(q.canonical);
        if (!q.userId || !q.time || !text) edge = { parent: null, status: 'insufficient' };
        else {
          const source = text.includes('［图片］') ? placeholders : index;
          const candidates = (source.get(`${q.userId}|${q.time}|${text}`) || []).filter(p => p.id !== row.id);
          if (candidates.length === 1 && candidates[0].floor < row.floor) edge = { parent: candidates[0].id, status: 'quote_match' };
          else edge = { parent: null, status: candidates.length > 1 ? 'ambiguous' : candidates.length ? 'conflict' : 'unresolved' };
        }
      }
      result.set(row.id, edge);
    }
    // Do not retain malformed/cyclic ID edges even when the site supplies them.
    for (const start of map.keys()) {
      const path = [], positions = new Map(); let id = start;
      while (result.get(id)?.parent) {
        if (positions.has(id)) { for (const bad of path.slice(positions.get(id))) result.set(bad, { parent: null, status: 'conflict' }); break; }
        positions.set(id, path.length); path.push(id); id = result.get(id).parent;
      }
    }
    return result;
  }
  function ancestors(id, rows, relations) {
    const chain = [], seen = new Set([id]); let current = relations.get(id)?.parent;
    while (current && !seen.has(current)) { seen.add(current); const row = rows.get(current); if (!row) break; chain.unshift(row); current = relations.get(current)?.parent; }
    return chain;
  }
  function olderPages(total, loaded, count) {
    let cursor = total;
    while (cursor > 0 && loaded.has(cursor)) cursor--;
    const pages = [];
    while (cursor > 0 && pages.length < count) { if (!loaded.has(cursor)) pages.push(cursor); cursor--; }
    return pages;
  }
  const api = { normalize, parsePostURL, pageURL, matchRelations, ancestors, olderPages };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TgbReaderCore = api;
})(globalThis);
