-- 2단계: 자동 분석 전용 열쇠 만들기 (결과에 나오는 값은 채팅·코드에 붙여넣지 마세요)
create table if not exists app_secrets (name text primary key, hash text not null);
alter table app_secrets enable row level security;

drop table if exists _new_key;
create temp table _new_key as
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as v;

insert into app_secrets
  select 'analysis', encode(sha256(convert_to(v,'UTF8')),'hex') from _new_key
  on conflict (name) do update set hash = excluded.hash;

create or replace function is_analyst() returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from public.app_secrets where name = 'analysis'
        and hash = encode(sha256(convert_to(coalesce(nullif(current_setting('request.headers', true),'')::json->>'x-analysis-key',''),'UTF8')),'hex')) $$;
grant execute on function is_analyst() to anon, authenticated;

drop policy if exists "analyst read" on reading_books;
drop policy if exists "analyst read" on reading_logs;
drop policy if exists "analyst read" on reading_insights;
drop policy if exists "analyst add"  on reading_insights;
create policy "analyst read" on reading_books    for select to anon using (public.is_analyst());
create policy "analyst read" on reading_logs     for select to anon using (public.is_analyst());
create policy "analyst read" on reading_insights for select to anon using (public.is_analyst());
create policy "analyst add"  on reading_insights for insert to anon with check (public.is_analyst());

-- 새로 만든 전용 열쇠 (지금 한 번만 보여요. 복사해 두세요)
select v as analysis_key from _new_key;
