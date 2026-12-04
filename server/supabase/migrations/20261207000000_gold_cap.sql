-- save 요약의 gold: 1e15 이상을 0(망가진 save)으로 보던 것을 9e15로 자른다(클라이언트 GOLD_MAX와 같음, src/core/economy/economy.js).
-- 700층대 골드가 1e15를 넘어 충돌 카드·관리 순위표에 0으로 보이던 것. 음수·숫자 아님은 save_int처럼 0. 다른 필드는 save_int 그대로.
-- 20261113000000_saves.sql은 이미 배포돼 여기서 바꾼다. save_summary는 시그니처 그대로라 replace(권한 유지).

create function public.save_gold(v jsonb)
returns bigint language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v) = 'number' and v::numeric >= 0 then least(trunc(v::numeric), 9e15)::bigint else 0 end;
$$;

create or replace function public.save_summary(d jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'bestFloor', public.save_int(d -> 'bestFloor'),
    'floor', public.save_int(d -> 'floor'),
    'diamonds', public.save_int(d -> 'diamonds'),
    'gold', public.save_gold(d -> 'gold'),
    'towerSum', case when jsonb_typeof(d -> 'towerLevels') = 'array'
      then (select coalesce(sum(public.save_int(e)), 0) from jsonb_array_elements(d -> 'towerLevels') e) else 0 end,
    'tutorialDone', coalesce(d -> 'tutorial' -> 'done' = 'true'::jsonb, false));
$$;

revoke all on function public.save_gold(jsonb) from public, anon, authenticated;
grant execute on function public.save_gold(jsonb) to service_role;
