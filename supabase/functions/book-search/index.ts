// 독서노트 책 검색 중계 함수 (Supabase Edge Function 이름: book-search)
// 브라우저 → 이 함수(본인 로그인 확인) → YES24. API Key는 Supabase Secrets의 YES24_API_KEY 에만 보관
const ORIGIN = 'https://chaeyoony.github.io';
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// 로그인한 사람이 이 앱의 주인인지 DB의 is_owner()로 확인
async function isOwner(req: Request) {
  const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/is_owner', {
    method: 'POST', body: '{}',
    headers: { apikey: req.headers.get('apikey') ?? '', Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
  });
  return r.ok && (await r.json()) === true;
}

async function yes24(query: string, category: string) {
  const u = 'https://apis.yes24.com/v1/goods/itemList?' + new URLSearchParams({ query, category, pageSize: '20', detail: 'Y' });
  const r = await fetch(u, { headers: { 'X-Api-Key': Deno.env.get('YES24_API_KEY') ?? '' }, signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) throw new Error(`YES24 ${r.status} ${j?.errorCode ?? ''} ${j?.message ?? ''}`.trim());
  return j.data?.items ?? [];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!(await isOwner(req))) return reply({ error: '로그인이 필요해요' }, 401);
    const { q } = await req.json().catch(() => ({}));
    const query = String(q ?? '').trim().slice(0, 100);
    if (!query) return reply({ error: '검색어가 없어요' }, 400);
    if (!Deno.env.get('YES24_API_KEY')) return reply({ error: 'YES24_API_KEY 가 아직 없어요' }, 500);
    let items = await yes24(query, 'BOOK');
    if (items.length < 5) items = items.concat(await yes24(query, 'FOREIGN').catch(() => []));   // 국내도서에 적으면 외국도서도
    // deno-lint-ignore no-explicit-any
    return reply({ items: items.map((x: any) => ({
      id: x.itemId, title: x.title, sub: x.subTitle, author: x.author, publisher: x.publisher, date: x.publishDate,
      pages: x.pages, cover: x.cover, shelf: x.goodsSortNm, intro: x.contentDetail?.bookIntroduction, toc: x.contentDetail?.tableOfContents,
    })) });
  } catch (e) {
    return reply({ error: (e as Error).message }, 502);
  }
});
