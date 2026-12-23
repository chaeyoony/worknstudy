-- AI 사용 일지 자동 업로드: 분석 전용 열쇠에 일지 '읽기'와 '추가'만 허용 (수정·삭제는 불가)
-- auth_step2.sql 을 실행한 뒤 Supabase SQL Editor에서 한 번만 Run
drop policy if exists "analyst read" on dash_ai_log;
drop policy if exists "analyst add"  on dash_ai_log;
create policy "analyst read" on dash_ai_log for select to anon using (public.is_analyst());
create policy "analyst add"  on dash_ai_log for insert to anon with check (public.is_analyst());

-- 결과에 두 줄(analyst read, analyst add)이 보이면 성공
select policyname, cmd from pg_policies where schemaname='public' and tablename='dash_ai_log' and policyname like 'analyst%';
