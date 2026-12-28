-- 일정 알림 준비: 표 4개 + 1분마다 확인하는 예약 (기존 일정 데이터는 건드리지 않아요. 여러 번 실행해도 괜찮아요)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 알림 받을 기기
create table if not exists public.push_subs (
  endpoint text primary key, p256dh text not null, auth text not null,
  hide_text boolean not null default false, created_at timestamptz not null default now()
);
-- 일정마다 따로 고른 알림 시간(분). -1 은 알림 없음, 줄이 없으면 기본값(30분 전)
-- event_id 가 mode:work / mode:school / mode:life 인 줄은 그 구분 전체를 끈 것
create table if not exists public.event_reminders (event_id text primary key, minutes integer not null);
-- 이미 보낸 알림(두 번 보내지 않기 위해)
create table if not exists public.push_sent (key text primary key, sent_at timestamptz not null default now());
-- 알림 열쇠: 알림 함수가 스스로 만들어 넣음. 화면에서는 읽을 수 없음
create table if not exists public.push_config (k text primary key, v text not null);

alter table public.push_subs enable row level security;
alter table public.event_reminders enable row level security;
alter table public.push_sent enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_subs, public.event_reminders, public.push_sent, public.push_config from anon, authenticated;
grant select, insert, update, delete on public.push_subs, public.event_reminders to authenticated;
grant all on public.push_subs, public.event_reminders, public.push_sent, public.push_config to service_role;

drop policy if exists "owner all" on public.push_subs;
create policy "owner all" on public.push_subs for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "owner all" on public.event_reminders;
create policy "owner all" on public.event_reminders for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- 예약 실행만 알림 함수를 부를 수 있게 하는 암호 (자동 생성)
insert into public.push_config (k, v) values ('cron', gen_random_uuid()::text || gen_random_uuid()::text) on conflict (k) do nothing;

-- 1분마다: 알림 받을 기기가 있을 때만 함수를 부름
select cron.schedule('notify-every-minute', '* * * * *', $$
  select net.http_post(
    url := 'https://pssnnrtfsrjzonogqkhd.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v from public.push_config where k = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 20000)
  where exists (select 1 from public.push_subs)
$$);
-- 매일 새벽 4시(한국): 오래된 기록 정리
select cron.schedule('notify-cleanup', '0 19 * * *', $$
  delete from public.push_sent where sent_at < now() - interval '7 days';
  delete from cron.job_run_details where end_time < now() - interval '3 days'
    and jobid in (select jobid from cron.job where jobname in ('notify-every-minute', 'notify-cleanup'))
$$);

-- 결과: 두 줄이 보이면 성공
select jobname, schedule, active from cron.job where jobname like 'notify-%' order by jobname;
