// 책줌읽짜: 예스24 검색 중간 서버 (Google Apps Script)
// 키는 코드에 적지 말고 '프로젝트 설정 → 스크립트 속성'에 YES24_KEY 로 저장하세요.
function doGet(e) {
  var q = String((e && e.parameter && e.parameter.q) || '').trim();
  if (!q || q.length > 100) return out({ error: '검색어를 확인해 주세요' });
  var key = PropertiesService.getScriptProperties().getProperty('YES24_KEY');
  if (!key) return out({ error: 'YES24_KEY가 설정되지 않았어요' });
  try {
    var items = search(q, 'BOOK', key);
    if (!items.length) items = search(q, 'FOREIGN', key);
    return out({ items: items });
  } catch (err) {
    return out({ error: String(err.message || err) });
  }
}

function search(q, category, key) {
  var url = 'https://apis.yes24.com/v1/goods/itemList?detail=Y&pageSize=20&category=' + category +
    '&query=' + encodeURIComponent(q);
  var res = UrlFetchApp.fetch(url, { headers: { 'X-Api-Key': key }, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 404) return [];   // 검색 결과 없음
  if (code !== 200) throw new Error('예스24 ' + code);
  var items = (JSON.parse(res.getContentText()).data || {}).items || [];
  return items.map(function (b) {
    return { title: b.title, author: b.author, publisher: b.publisher, date: b.publishDate,
      cover: b.cover, pages: b.pages, sort: b.goodsSortNm, link: b.link };
  });
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
