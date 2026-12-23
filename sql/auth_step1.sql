-- 1단계: 본인 계정에 권한 주기 (기존 접근 방식은 그대로라 앱은 평소처럼 동작해요)
-- 아래 '여기에_내_이메일' 을 로그인 계정 이메일로 바꾼 뒤 Run
create table if not exists app_owner (user_id uuid primary key);
alter table app_owner enable row level security;

insert into app_owner
  select id from auth.users where lower(email) = lower('여기에_내_이메일')
  on conflict do nothing;

create or replace function is_owner() returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from public.app_owner where user_id = auth.uid()) $$;
grant execute on function is_owner() to anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['bucket_items','bucket_tags','dash_ai_log','dash_curriculum','dash_event_tags','dash_events',
    'dash_note_groups','dash_notes','dash_settings','dash_todos','dash_vacation','dash_weekly','habit_records','habits',
    'reading_books','reading_insights','reading_logs']
  loop
    execute format('drop policy if exists "owner all" on public.%I', t);
    execute format('create policy "owner all" on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

-- 결과가 1 이면 성공 (0 이면 이메일이 다른 것)
select count(*) as owner_count from app_owner;
