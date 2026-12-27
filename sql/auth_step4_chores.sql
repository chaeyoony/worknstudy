-- 4단계: 집안일·식물 표에 본인 로그인 계정 권한 추가
-- (1단계 표 목록에서 빠져 있어, 로그인하면 집안일·식물이 비어 보이던 문제)
-- 데이터는 건드리지 않고, 기존 권한도 그대로 둬요. daye_mng 앱은 로그인 없이 chores를 쓰므로 기존 권한을 지우면 안 돼요.
do $$
declare t text;
begin
  foreach t in array array['chores','chore_records','plants','plant_records']
  loop
    execute format('drop policy if exists "owner all" on public.%I', t);
    execute format('create policy "owner all" on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

-- 결과: 표 4개에 모두 "owner all" 이 보이면 성공
select tablename, policyname, roles from pg_policies
where schemaname='public' and tablename in ('chores','chore_records','plants','plant_records')
order by tablename, policyname;
