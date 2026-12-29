// 일정 알림 함수 (Supabase Edge Function 이름: notify)
// ① 1분마다 예약 실행 → 지금 알릴 일정을 찾아 기기로 보냄   ② 화면에서 본인이 부름 → 알림 켜기용 공개 열쇠, 시험 알림
// 열쇠는 처음 실행할 때 스스로 만들어 push_config 표에 보관하므로 따로 넣을 Secret이 없음
const ORIGIN = 'https://chaeyoony.github.io';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const DEFAULT_MIN = 30, MORNING = 8 * 60, LATE = 10;   // 기본 30분 전 / 아침 8시 / 늦어도 10분 안의 것만 보냄
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// ---------- DB ----------
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
async function db(path: string, method = 'GET', body?: unknown, prefer = ''): Promise<Row[]> {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { apikey: SERVICE, ...(SERVICE.startsWith('eyJ') ? { Authorization: `Bearer ${SERVICE}` } : {}), 'Content-Type': 'application/json', Prefer: prefer },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`DB ${path.split('?')[0]} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : [];
}
const conf = async (k: string) => (await db(`push_config?k=eq.${k}&select=v`))[0]?.v as string | undefined;

async function isOwner(req: Request) {
  const r = await fetch(`${URL_}/rest/v1/rpc/is_owner`, {
    method: 'POST', body: '{}',
    headers: { apikey: req.headers.get('apikey') ?? '', Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
  });
  return r.ok && (await r.json()) === true;
}

// ---------- 웹 푸시 (RFC 8291 암호화 + RFC 8292 서명) ----------
type Bytes = Uint8Array<ArrayBuffer>;
const enc = (s: string) => new TextEncoder().encode(s) as Bytes;
const b64 = (b: ArrayBuffer | Bytes) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) as Bytes;
const join = (...a: Bytes[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, DH = { name: 'ECDH', namedCurve: 'P-256' };

async function vapid(): Promise<{ pub: string; jwk: JsonWebKey }> {
  let v = await conf('vapid');
  if (!v) {
    const k = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']) as CryptoKeyPair;
    const made = { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
    await db('push_config?on_conflict=k', 'POST', { k: 'vapid', v: JSON.stringify(made) }, 'resolution=ignore-duplicates');
    v = await conf('vapid');   // 동시에 만들어졌어도 먼저 저장된 것 하나만 씀
  }
  return JSON.parse(v!);
}
async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function encrypt(sub: Row, text: string) {
  const ua = unb64(sub.p256dh), me = await crypto.subtle.generateKey(DH, true, ['deriveBits']) as CryptoKeyPair;
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, DH, false, []) }, me.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), shared, join(enc('WebPush: info\0'), ua, mine), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, enc('Content-Encoding: nonce\0'), 12);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc(text), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, new Uint8Array(body));
}
async function send(sub: Row, msg: Row, ttl: number) {
  const { pub, jwk } = await vapid();
  const head = b64(enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claim = b64(enc(JSON.stringify({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: ORIGIN })));
  const key = await crypto.subtle.importKey('jwk', jwk, EC, false, ['sign']);
  const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc(`${head}.${claim}`)));
  const r = await fetch(sub.endpoint, {
    method: 'POST', body: await encrypt(sub, JSON.stringify(msg)), signal: AbortSignal.timeout(10000),
    headers: { Authorization: `vapid t=${head}.${claim}.${sig}, k=${pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high' },
  });
  const why = r.ok ? (await r.body?.cancel(), '') : (await r.text()).slice(0, 200);
  if (r.status === 404 || r.status === 410) await db(`push_subs?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, 'DELETE');   // 알림을 끈 기기
  return { ok: r.ok, status: r.status, why };
}

// ---------- 날짜·반복 (index.html의 repeatsOn과 같은 규칙) ----------
const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const dayNo = (ds: string) => Date.parse(ds + 'T00:00:00Z') / 86400000;
const addDays = (ds: string, n: number) => new Date((dayNo(ds) + n) * 86400000).toISOString().slice(0, 10);
export function repeatsOn(base: string, r: Row, ds: string) {
  if (ds <= base || (r.endType === 'date' && r.endDate && ds > r.endDate)) return false;
  const intv = r.interval || 1, max = r.endType === 'count' ? (r.endCount || 1) : Infinity;
  const every = (n: number) => n > 0 && n % intv === 0 && n / intv < max;
  const n = dayNo(ds) - dayNo(base);
  if (r.type === 'daily') return every(n);
  if (r.type === 'weekly') {
    const days = r.days || [], b = (new Date(base + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const hit = (i: number) => Math.floor((b + i) / 7) % intv === 0 && days.includes(DOW[(b + i + 1) % 7]);
    if (!hit(n)) return false;
    if (max === Infinity) return true;
    let c = 0; for (let i = 1; i <= n && c < max; i++) if (hit(i)) c++;
    return c < max;
  }
  const [sy, sm, sd] = base.split('-').map(Number), [ty, tm, td] = ds.split('-').map(Number);
  if (td !== sd) return false;
  if (r.type === 'monthly') return every((ty - sy) * 12 + tm - sm);
  if (r.type === 'yearly') return tm === sm && every(ty - sy);
  return false;
}
const parse = (v: unknown, d: unknown) => { if (v == null || v === '') return d; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return d; } };
const LABEL: Row = { work: '회사', school: '공부', life: '일상' };
const left = (m: number) => m <= 0 ? '지금' : m < 60 ? `${m}분 뒤` : m < 1440 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''} 뒤` : '내일';

// 지금(한국 시각) 보내야 할 알림 목록
export function dueNow(events: Row[], minutes: Record<string, number>, now: Date) {
  const kst = new Date(now.getTime() + 9 * 3600000).toISOString(), today = kst.slice(0, 10);
  const cur = +kst.slice(11, 13) * 60 + +kst.slice(14, 16), out: Row[] = [], day: { t: string; name: string }[] = [];
  for (const e of events) {
    const m = minutes[e.id] ?? DEFAULT_MIN;
    if (m < 0 || minutes[`mode:${e.mode}`] < 0) continue;   // 이 일정만 끔 / 회사·공부·일상 중 끈 구분
    const r = parse(e.repeat, null) as Row | null, rep = r?.type && r.type !== 'none' ? r : null, exc = parse(e.exceptions, []) as string[];
    const starts = (ds: string) => !exc.includes(ds) && (ds === e.date || (!!rep && repeatsOn(e.date, rep, ds)));
    const time = /^\d\d:\d\d/.test(e.time || '') ? e.time.slice(0, 5) : '';
    // 아침 정리: 오늘 시작하는 일정 전부 + 며칠짜리 일정의 중간 날
    if (starts(today)) day.push({ t: time, name: e.content });
    else if (!rep && e.date < today && e.date_end && today <= e.date_end && !exc.includes(today)) day.push({ t: '', name: e.content });
    if (time) {
      for (const d of [-1, 0, 1]) {
        const ds = addDays(today, d);
        if (!starts(ds)) continue;
        const wait = d * 1440 + +time.slice(0, 2) * 60 + +time.slice(3) - cur, late = m - wait;   // 시작까지 남은 분 / 알릴 시각에서 지난 분
        if (late < 0 || late > LATE) continue;
        out.push({ key: `e|${e.id}|${ds}|${time}|${m}`, ttl: Math.max(600, wait * 60), tag: `${e.id}|${ds}`, title: e.content,
          body: `${wait >= 1440 ? '내일 ' : ''}${time} 시작${wait >= 1440 ? '' : wait < 0 ? '' : ` · ${left(wait)}`}${LABEL[e.mode] ? ` · ${LABEL[e.mode]}` : ''}`,
          hTitle: '일정이 있어요', hBody: `${wait >= 1440 ? '내일 ' : ''}${time} 시작` });
      }
    }
  }
  day.sort((a, b) => a.t.localeCompare(b.t));   // 시간 없는 일정 먼저, 그다음 시간순
  if (day.length && cur >= MORNING && cur <= MORNING + LATE) {
    out.push({ key: `m|${today}`, ttl: 6 * 3600, tag: `m|${today}`, title: `오늘 일정 ${day.length}개`,
      body: day.slice(0, 6).map((e) => `· ${e.t ? e.t + ' ' : ''}${e.name}`).join('\n') + (day.length > 6 ? `\n외 ${day.length - 6}개` : ''),
      hTitle: '오늘 일정이 있어요', hBody: `${day.length}개` });
  }
  return out;
}

async function run() {
  const now = new Date(), from = addDays(new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10), -1);
  await db('push_config?on_conflict=k', 'POST', { k: 'last_run', v: now.toISOString() }, 'resolution=merge-duplicates');
  const events: Row[] = [];
  for (let o = 0;; o += 1000) {
    const p = await db(`dash_events?select=id,mode,content,date,date_end,time,repeat,exceptions&or=(repeat.not.is.null,date.gte.${from},date_end.gte.${from})&order=id&limit=1000&offset=${o}`);
    events.push(...p); if (p.length < 1000) break;
  }
  const [subs, rem] = await Promise.all([db('push_subs?select=*'), db('event_reminders?select=*&limit=10000')]);
  let sent = 0;
  for (const n of dueNow(events, Object.fromEntries(rem.map((r) => [r.event_id, r.minutes])), now)) {
    const mine = await db('push_sent?on_conflict=key', 'POST', { key: n.key }, 'resolution=ignore-duplicates,return=representation');
    if (!mine.length) continue;   // 이미 보냄
    const res = await Promise.all(subs.map((s) => send(s, { title: s.hide_text ? n.hTitle : n.title, body: s.hide_text ? n.hBody : n.body, tag: n.tag }, n.ttl).catch((e) => ({ ok: false, status: 0, why: String(e) }))));
    if (res.some((r) => r.ok)) sent++;
    else { console.error('보내기 실패', res.map((r) => `${r.status} ${r.why}`).join(' / ')); await db(`push_sent?key=eq.${encodeURIComponent(n.key)}`, 'DELETE'); }   // 다음 1분에 다시 시도
  }
  return { sent };
}

if (!Deno.env.get('NOTIFY_TEST')) Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const cron = req.headers.get('x-cron-secret');
    if (cron) return cron === await conf('cron') ? reply(await run()) : reply({ error: '암호가 달라요' }, 401);
    if (!(await isOwner(req))) return reply({ error: '로그인이 필요해요' }, 401);
    const { action, endpoint } = await req.json().catch(() => ({}));
    if (action === 'key') return reply({ key: (await vapid()).pub, last_run: await conf('last_run') ?? null, modes: true });
    if (action === 'test') {
      const sub = (await db(`push_subs?endpoint=eq.${encodeURIComponent(String(endpoint ?? ''))}&select=*`))[0];
      if (!sub) return reply({ error: '이 기기가 등록되어 있지 않아요. 알림을 껐다가 다시 켜주세요' }, 400);
      // 실제 알림과 같은 모양으로. tag가 같으면 앞의 알림을 소리 없이 바꿔치기하므로 매번 다르게
      const r = await send(sub, { title: sub.hide_text ? '일정이 있어요' : '치과 예약 (시험 알림)', body: sub.hide_text ? '14:00 시작 (시험 알림)' : '14:00 시작 · 30분 뒤 · 일상', tag: `test|${Date.now()}` }, 600);
      return r.ok ? reply({ ok: true }) : reply({ error: `알림 서버 ${r.status} ${r.why}` }, 502);
    }
    return reply({ error: '알 수 없는 요청' }, 400);
  } catch (e) {
    console.error(e);
    return reply({ error: (e as Error).message }, 500);
  }
});
