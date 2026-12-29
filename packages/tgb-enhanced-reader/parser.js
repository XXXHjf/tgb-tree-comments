(function (root) {
  'use strict';
  // Verified image ↔ quote-text pairs from the real PC samples. Unknown
  // expressions keep their image identity; they are not silently discarded.
  const faces = Object.freeze({ '002': '吐舌头', '003': '为什么', '004': '思考', '007': '牛逼', '018': '流血', '021': '生气' });
  function safeURL(value, base, image = false) {
    if (!value) return '';
    try { const url = new URL(value, base); return ['https:', 'http:'].includes(url.protocol) && (!image || url.protocol === 'https:') ? url.href : ''; } catch { return ''; }
  }
  function imageURL(node, base) { return safeURL(node.getAttribute('data-original') || node.getAttribute('data-src') || node.getAttribute('src2') || node.getAttribute('src'), base, true); }
  function canonical(node, base) {
    if (!node) return '';
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1) return '';
    if (['SCRIPT', 'STYLE', 'IFRAME', 'NOSCRIPT'].includes(node.tagName)) return '';
    if (node.tagName === 'BR') return '\n';
    if (node.tagName === 'IMG') {
      const url = imageURL(node, base); const face = url.match(/\/images\/face\/(\d{3})\.png(?:[?#]|$)/);
      return face && faces[face[1]] ? `[${faces[face[1]]}]` : `[图片:${url}]`;
    }
    return [...node.childNodes].map(child => canonical(child, base)).join('') + (['P', 'DIV', 'LI'].includes(node.tagName) ? '\n' : '');
  }
  function cleanContent(node, targetDocument, base) {
    const fragment = targetDocument.createDocumentFragment();
    const allowed = new Set(['P', 'DIV', 'SPAN', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'A', 'IMG', 'PRE', 'CODE']);
    function copy(source, parent) {
      if (source.nodeType === 3) { parent.append(targetDocument.createTextNode(source.textContent)); return; }
      if (source.nodeType !== 1 || ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SVG', 'MATH'].includes(source.tagName)) return;
      if (!allowed.has(source.tagName)) { for (const child of source.childNodes) copy(child, parent); return; }
      const element = targetDocument.createElement(source.tagName.toLowerCase());
      if (source.tagName === 'A') { const href = safeURL(source.getAttribute('href'), base); if (href) { element.href = href; element.target = '_blank'; element.rel = 'noopener noreferrer'; } }
      if (source.tagName === 'IMG') {
        const src = imageURL(source, base); if (!src) return;
        element.src = src; element.loading = 'lazy'; element.alt = source.getAttribute('alt') || '';
        if (/\/images\/face\/\d+\.png/.test(src)) { element.className = 'tgr-face'; element.alt = `[${faces[src.match(/(\d{3})\.png/)[1]] || '表情'}]`; }
        else element.className = 'tgr-image';
      }
      // Only local text presentation survives. No URLs, layout, handlers or IDs.
      for (const prop of ['color', 'fontWeight', 'fontStyle', 'textDecoration', 'textAlign']) if (source.style?.[prop]) element.style[prop] = source.style[prop];
      for (const child of source.childNodes) copy(child, element);
      parent.append(element);
    }
    for (const child of node?.childNodes || []) copy(child, fragment);
    return fragment;
  }
  function contentHTML(node, base) {
    const holder = node.ownerDocument.createElement('div'); holder.append(cleanContent(node, node.ownerDocument, base)); return holder.innerHTML;
  }
  function parseDocument(doc, url) {
    const Core = root.TgbReaderCore;
    const post = Core.parsePostURL(url); if (!post) throw new Error('不是支持的帖子地址');
    const author = doc.querySelector('.data-userid a[data-user-id]');
    if (!author || !/^\d+$/.test(author.dataset.userId || '')) throw new Error('无法识别帖子作者；页面可能要求登录或验证，已停止读取。');
    const report = [...doc.querySelectorAll('[data-topic-id]')].find(node => !node.closest('.comment-data') && node.dataset.topicId);
    const topicId = report?.dataset.topicId || doc.querySelector('[data-topic-id]')?.dataset.topicId || '';
    const pager = [...doc.querySelectorAll('.t_page01')].find(node => node.textContent.includes('共'));
    const pagination = pager?.textContent.match(/共\s*(\d+)\s*\/\s*(\d+)\s*页/);
    const page = Number(pagination?.[1] || post.page);
    const total = Number(pagination?.[2] || 1);
    if (!Number.isSafeInteger(total) || total < page || page < 1) throw new Error('分页数据异常，已停止读取。');
    const comments = [];
    for (const element of doc.querySelectorAll('.comment-lists.list-reply > .comment-data')) {
      const body = element.querySelector('.comment-data-text');
      const id = body?.id.match(/^reply(\d+)$/)?.[1];
      const userId = element.getAttribute('ustr') || element.querySelector('.user-name[data-user-id]')?.dataset.userId;
      const user = element.querySelector('.user-name');
      const replyControl = element.querySelector('a[data-post-date][data-reply-id]');
      const time = replyControl?.dataset.postDate || element.querySelector('.pcyclspan')?.textContent.trim();
      const floorText = element.querySelector('.comment-data-button > span.left')?.textContent.trim() || '';
      const specialFloor = floorText.match(/^(沙发|板凳|地板)/)?.[1];
      const floor = Number(floorText.match(/第\s*(\d+)\s*楼/)?.[1] || ({ 沙发: 1, 板凳: 2, 地板: 3 })[specialFloor]);
      if (!id || !userId || !time || !floor) throw new Error('评论字段不完整；未将这页计入已加载。');
      const quote = element.querySelector('.comment-data-quote'); const quoteBody = quote?.querySelector('.data-quote-text');
      const quoteAuthor = quote?.querySelector('a[data-user-id]');
      const quoteTime = quote?.querySelector('.data-quote-right > div span')?.textContent.trim();
      comments.push({ id, userId, author: user?.textContent.trim() || replyControl?.dataset.userName || '原站用户',
        time, floor, floorLabel: specialFloor || `第${floor}楼`, page,
        likes: Number([...element.querySelectorAll('[data-useful-num][onclick]')].find(node => node.getAttribute('onclick').startsWith('AddUseful('))?.dataset.usefulNum || 0),
        html: contentHTML(body, url), canonical: canonical(body, url).trim(), text: body.textContent.trim(),
        avatar: imageURL(element.querySelector('.comment-data-left img') || doc.createElement('img'), url),
        quote: quote ? { id: quote.querySelector('[data-quote-id]')?.dataset.quoteId || null,
          userId: quoteAuthor?.dataset.userId || '', author: quoteAuthor?.textContent.trim() || '未知作者',
          time: quoteTime || '', canonical: canonical(quoteBody, url).trim(), text: quoteBody?.textContent.trim() || '', html: quoteBody ? contentHTML(quoteBody, url) : '' } : null });
    }
    if (!comments.length && total > 1) throw new Error('未读取到评论；可能已失去登录状态或页面结构发生变化。');
    return { post, authorId: author.dataset.userId, authorName: author.textContent.trim(), topicId, page, total, comments, capturedAt: new Date().toISOString() };
  }
  const api = { faces, safeURL, imageURL, canonical, cleanContent, parseDocument };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TgbReaderParser = api;
})(globalThis);
