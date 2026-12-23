-- 3단계: 로그인한 본인(과 분석 전용 열쇠)만 접근하도록 잠그기
do $$
declare t text; p record;
begin
  foreach t in array array['bucket_items','bucket_tags','dash_ai_log','dash_curriculum','dash_event_tags','dash_events',
    'dash_note_groups','dash_notes','dash_settings','dash_todos','dash_vacation','dash_weekly','habit_records','habits',
    'reading_books','reading_insights','reading_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname='public' and tablename=t
             and policyname not in ('owner all','analyst read','analyst add')
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

-- 결과에 줄이 하나도 없어야 정상 (잠기지 않은 표가 있으면 여기에 나와요)
select tablename from pg_tables where schemaname='public' and not rowsecurity;
