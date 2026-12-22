-- 관심사 분석 결과 저장 (Supabase SQL Editor에 붙여넣고 Run 한 번)
create table if not exists reading_insights (
  id         uuid primary key default gen_random_uuid(),
  data       jsonb not null,
  created_at timestamptz not null default now()
);
alter table reading_insights enable row level security;
drop policy if exists "anon all reading_insights" on reading_insights;
create policy "anon all reading_insights" on reading_insights for all to anon using (true) with check (true);
