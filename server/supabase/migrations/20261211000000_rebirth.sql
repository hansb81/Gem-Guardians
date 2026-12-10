-- 환생(docs/rebirth.md 8장 서버, 11장): save 요약·순위표 줄에 환생 횟수, 지표 이벤트 rebirth. 더하기만 - 앞 마이그레이션은 안 고친다.
-- save-put의 환생 블록 검사·유지(구버전 앱이 블록을 빼고 올릴 때)는 _shared/rebirth.ts(TS)가 하고, 여기는 읽기 함수만 더한다.
-- 스위치(config/rebirth.json enabled)가 꺼진 지금은 저장에 rebirth 블록이 없어 새 필드는 모두 0 - 라이브 동작은 그대로.

-- ---------- save 요약 ----------
-- 20261207000000_gold_cap.sql 본문 + rebirths(rebirth.count), rebirthStonesTotal(rebirth.stonesTotal). 블록 없음 = 0.
-- 시그니처 그대로라 replace(권한 유지). 이미 있는 줄의 summary는 다음 save-put 때 새로 계산된다(그 전엔 키 없음 = 0으로 읽는다).
create or replace function public.save_summary(d jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'bestFloor', public.save_int(d -> 'bestFloor'),
    'floor', public.save_int(d -> 'floor'),
    'diamonds', public.save_int(d -> 'diamonds'),
    'gold', public.save_gold(d -> 'gold'),
    'towerSum', case when jsonb_typeof(d -> 'towerLevels') = 'array'
      then (select coalesce(sum(public.save_int(e)), 0) from jsonb_array_elements(d -> 'towerLevels') e) else 0 end,
    'tutorialDone', coalesce(d -> 'tutorial' -> 'done' = 'true'::jsonb, false),
    'rebirths', public.save_int(d -> 'rebirth' -> 'count'),
    'rebirthStonesTotal', public.save_int(d -> 'rebirth' -> 'stonesTotal'));
$$;

-- save-put 검사용: 서버에 있는 환생 블록(없으면 null). data 전체를 함수 밖으로 꺼내지 않으려고 따로 둔다.
create function public.save_rebirth(p_player uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select data -> 'rebirth' from public.saves where player_id = p_player;
$$;

-- ---------- 일반 순위표 줄에 rebirths ----------
-- 20261116000000_admin.sql 본문 + rebirths(saves.summary, 없으면 0). 정렬은 그대로(최고 층, 동점은 먼저 닿은 순).
-- 반환 열이 바뀌어 drop + create. 옛 rank-top 함수는 모르는 열을 안 읽으므로 마이그레이션이 함수 배포보다 먼저여도 된다.
drop function public.rank_normal_top(int);
create function public.rank_normal_top(p_limit int)
returns table (player_id uuid, nickname text, statue text, best_floor int, reached_at timestamptz, rank bigint, total bigint, rebirths int)
language sql stable security invoker set search_path = '' as $$
  with b as (
    select n.player_id, p.nickname, p.statue, n.best_floor, n.reached_at
      from public.normal_best n join public.players p on p.id = n.player_id
     where p.nickname is not null and not p.banned and p.deleted_at is null and not p.rank_hidden
  ), top as (
    select *, row_number() over (order by best_floor desc, reached_at asc) rank, count(*) over () total
      from b order by best_floor desc, reached_at asc limit p_limit
  )
  select top.player_id, top.nickname, top.statue, top.best_floor, top.reached_at, top.rank, top.total,
         coalesce((s.summary ->> 'rebirths')::int, 0)
    from top left join public.saves s on s.player_id = top.player_id
   order by top.rank;
$$;

-- ---------- 지표 이벤트 rebirth(docs/rebirth.md 8장: count, runBest, stones, playMinutes) ----------
-- 기기가 지표 묶음(body.metrics.rebirths)에 실어 보낸다. 같은 (플레이어, count)는 한 줄(다시 보내도 두 번 안 셈).
-- player_days처럼 players 삭제 때 cascade, 계정 삭제 요청(me_delete)은 지표처럼 남긴다(집계는 metrics_players만).
create table public.rebirth_events (
  player_id    uuid not null references public.players on delete cascade,
  count        int not null,             -- 몇 번째 환생(1부터)
  day          date not null,            -- 기기 묶음의 KST 날짜
  run_best     int not null,             -- 끝낸 판의 최고 층(runBest)
  stones       int not null,             -- 받은 환생석
  play_minutes int not null,             -- 끝낸 판의 전투 화면 시간(분)
  app_build    int,
  at           timestamptz not null default now(),
  primary key (player_id, count)
);
create index rebirth_events_day_idx on public.rebirth_events (day);
alter table public.rebirth_events enable row level security;
revoke all on public.rebirth_events from anon, authenticated;
grant select, insert, update, delete on public.rebirth_events to service_role;

-- p_events = _shared/metrics.ts metricsOf가 검사한 rebirths 배열([{count, runBest, stones, playMinutes}]), p_day = 묶음 day.
create function public.metrics_rebirths(p_player uuid, p_build int, p_day date, p_events jsonb)
returns void language sql security invoker set search_path = '' as $$
  insert into public.rebirth_events (player_id, count, day, run_best, stones, play_minutes, app_build)
  select p_player, (e ->> 'count')::int, p_day, (e ->> 'runBest')::int, (e ->> 'stones')::int, (e ->> 'playMinutes')::int, p_build
    from jsonb_array_elements(p_events) e
  on conflict (player_id, count) do nothing;
$$;

-- 관리자 지표 탭 "하루 환생 수": [{day, n, players}] 날짜 오름차순. 제외 대상(metrics_players 밖)은 뺀다.
create function public.admin_metrics_rebirths(p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', n, 'players', players) order by day), '[]'::jsonb)
    from (select e.day, count(*)::int n, count(distinct e.player_id)::int players
            from public.rebirth_events e join public.metrics_players p on p.id = e.player_id
           where e.day between p_from and p_to group by e.day) x;
$$;

revoke all on function public.save_rebirth(uuid), public.rank_normal_top(int), public.metrics_rebirths(uuid, int, date, jsonb),
  public.admin_metrics_rebirths(date, date) from public, anon, authenticated;
grant execute on function public.save_rebirth(uuid), public.rank_normal_top(int), public.metrics_rebirths(uuid, int, date, jsonb),
  public.admin_metrics_rebirths(date, date) to service_role;
