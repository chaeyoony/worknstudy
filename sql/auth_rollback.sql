-- 되돌리기: 잠그기 전처럼 로그인 없이 접근 가능하게 (문제가 생겼을 때만)
do $$
declare t text;
begin
  foreach t in array array['bucket_items','bucket_tags','dash_ai_log','dash_curriculum','dash_event_tags','dash_events',
    'dash_note_groups','dash_notes','dash_settings','dash_todos','dash_vacation','dash_weekly','habit_records','habits',
    'reading_books','reading_insights','reading_logs']
  loop
    execute format('drop policy if exists "temp anon all" on public.%I', t);
    execute format('create policy "temp anon all" on public.%I for all to anon using (true) with check (true)', t);
  end loop;
end $$;
