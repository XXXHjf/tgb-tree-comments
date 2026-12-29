const TOPIC_ID = '990001000001';
const AUTHOR_ID = '990001000002';
const VISITOR_ID = '990001000003';
const AUTHOR_NAME = '示例发帖人';
const TIMESTAMP = '2001-01-01 12:00';
const LIKED_FLOOR = 2466;
const SEARCH_FLOOR = 2478;
const replyId = floor => String(990002000000 + floor);
const bodyText = floor => `第 ${floor} 段合成留言`;
const latestText = floor => `第 ${floor} 段新增合成留言`;

function comment(floor, latest) {
  const id = replyId(floor);
  const isAuthor = latest || floor % 3 === 0;
  const userId = isAuthor ? AUTHOR_ID : VISITOR_ID;
  const author = isAuthor ? AUTHOR_NAME : '示例读者';
  const label = ['沙发', '板凳', '地板'][floor - 1] ?? `第${floor}楼`;
  const likes = floor === LIKED_FLOOR ? 64 : 0;
  const text = latest ? latestText(floor) : bodyText(floor);
  return `<div class="comment-data" ustr="${userId}">
    <a class="user-name" data-user-id="${userId}">${author}</a>
    <span class="pcyclspan">${TIMESTAMP}</span>
    <div class="comment-data-text" id="reply${id}"><span onclick="void(0)">${text}</span></div>
    <div class="comment-data-button">
      <span class="left">${label}</span>
      <a data-reply-id="${id}" data-useful-num="${likes}" onclick="AddUseful(${id})">赞</a>
      <a data-reply-id="${id}" data-post-date="${TIMESTAMP}" onclick="getBody(${id})">回复</a>
    </div>
  </div>`;
}

function documentHTML(page, total, { latest = false, sorting = false } = {}) {
  const comments = Array.from({ length: latest ? 5 : 50 }, (_, index) =>
    comment((page - 1) * 50 + index + 1, latest)).join('');
  return `<!doctype html>
    <title>合成测试主题</title>
    <div class="data-userid"><a data-user-id="${AUTHOR_ID}">${AUTHOR_NAME}</a></div>
    <a data-topic-id="${TOPIC_ID}"></a>
    <div class="comment-content left">
      ${sorting ? '<div class="comment-nav" style="display:flex!important">原站排序</div>' : ''}
      <div class="comment-lists list-reply">${comments}</div>
      <div class="t_page"><div class="t_page01">共 <b>${page}</b> / ${total} 页</div></div>
    </div>`;
}

module.exports = { AUTHOR_ID, AUTHOR_NAME, TOPIC_ID, TIMESTAMP, LIKED_FLOOR, SEARCH_FLOOR, replyId, bodyText, latestText, documentHTML };
