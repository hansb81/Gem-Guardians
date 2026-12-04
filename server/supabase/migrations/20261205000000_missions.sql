-- 일일·주간 임무 상자 + 업적 받기(docs/missions.md 6-2). 보상표는 Edge(mission-claim)가 _shared/missions.json(= config/missions.json)을
-- p_conf로 넘긴다(att_claim의 p_bundles와 같은 방식) - 기기가 보낸 보상은 쓰지 않는다.
--   daily  : tx msn:d:{KST 오늘}  - key가 p_today가 아니면 거절. 보상 = spiritStones + 요일(월~일) items.
--   weekly : tx msn:w:{ISO 주}    - key가 p_week(= comp_season, 경쟁 시즌 id와 같은 계산)가 아니면 거절.
--   ach    : tx ach:{id}          - key = id 목록(최대 70, [모두 받기]). 층 업적은 players.best_floor보다 목표가 높으면 그 줄만 거절.
-- 새 tx에는 min_build = p_conf.minBuild(docs/app-update.md 4-3) - 옛 앱이 claims-pending으로 받아 버리지 않게.

-- 순서: badRequest -> banned -> updateRequired -> 줄마다(badKey | unknown | floor | already).
-- 결과 { ok, granted:[{txId, bundle}], rejected:[{key, reason}] }. 요청 전체가 안 되면 { ok:false, reason }.
create function public.mission_claim(p_player uuid, p_kind text, p_key jsonb, p_conf jsonb,
  p_today date default public.save_kst_date(now()), p_week text default public.comp_season(now()), p_build int default 0)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_banned boolean;
  v_best int;
  v_min int := (p_conf ->> 'minBuild')::int;
  v_keys text[];
  k text;
  v_tx text;
  v_bundle jsonb;
  v_branch text;
  v_target text;
  granted jsonb := '[]'::jsonb;
  rejected jsonb := '[]'::jsonb;
begin
  if p_kind in ('daily', 'weekly') and jsonb_typeof(p_key) = 'string' then
    v_keys := array[p_key #>> '{}'];
  elsif p_kind = 'ach' and jsonb_typeof(p_key) = 'array' and jsonb_array_length(p_key) between 1 and 70
        and not exists (select 1 from jsonb_array_elements(p_key) x where jsonb_typeof(x) <> 'string') then
    select array_agg(x) into v_keys from jsonb_array_elements_text(p_key) x;
  else
    return jsonb_build_object('ok', false, 'reason', 'badRequest');
  end if;
  if p_conf is null or v_min is null then return jsonb_build_object('ok', false, 'reason', 'badRequest'); end if;

  select banned, coalesce(best_floor, 0) into v_banned, v_best from public.players where id = p_player;
  if not found then return jsonb_build_object('ok', false, 'reason', 'notFound'); end if;
  if coalesce(v_banned, false) then return jsonb_build_object('ok', false, 'reason', 'banned'); end if;
  if coalesce(p_build, 0) < v_min then return jsonb_build_object('ok', false, 'reason', 'updateRequired'); end if;

  foreach k in array v_keys loop
    v_bundle := null;
    if p_kind = 'daily' then
      if k is distinct from to_char(p_today, 'YYYY-MM-DD') then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'badKey');
        continue;
      end if;
      v_tx := 'msn:d:' || k;
      v_bundle := jsonb_build_object('spiritStones', p_conf #> '{daily,chest,spiritStones}',
                    'items', p_conf -> 'daily' -> 'chest' -> 'itemsByIsoDay' -> (extract(isodow from p_today)::int - 1));
    elsif p_kind = 'weekly' then
      if k is distinct from p_week then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'badKey');
        continue;
      end if;
      v_tx := 'msn:w:' || k;
      v_bundle := p_conf #> '{weekly,chest}';
    else
      select l ->> 'branch', s ->> 'target', s -> 'bundle' into v_branch, v_target, v_bundle
        from jsonb_array_elements(p_conf -> 'achievements') l, jsonb_array_elements(l -> 'steps') s
       where s ->> 'id' = k;
      if v_bundle is null then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'unknown');
        continue;
      end if;
      if v_branch = 'floor' and v_target::int > v_best then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'floor');
        continue;
      end if;
      v_tx := 'ach:' || k;
    end if;
    -- 같은 tx(이미 받음, 목록 안 중복) = already. 줄마다 따로라 한 줄이 막혀도 나머지는 받는다.
    insert into public.claims (player_id, tx_id, kind, bundle, min_build)
    values (p_player, v_tx, case when p_kind = 'ach' then 'ach' else 'msn' end, v_bundle, v_min)
    on conflict (player_id, tx_id) do nothing;
    if found then
      granted := granted || jsonb_build_object('txId', v_tx, 'bundle', v_bundle);
    else
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'already');
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'granted', granted, 'rejected', rejected);
end $$;

-- ---------- 밤 정리: 지난 날짜·주 claims ----------
-- 일일 상자·주간 상자·출석은 서버가 오늘·이번 주만 받아 주므로(att_claim은 attendance.last_date로 판정) 지난 줄이 없어도
-- 두 번 받을 수 없다. msn:d·att 7일, msn:w 14일 지난 것만. 업적(ach:)은 지우지 않는다.
-- 기기가 아직 지급 확인 안 한 줄(granted_at null)은 남긴다 - 지우면 그 보상이 claims-pending에서 사라진다.
create function public.claims_prune(p_today date default public.save_kst_date(now()))
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  delete from public.claims
   where granted_at is not null
     and ((tx_id like 'msn:d:%' or tx_id like 'att:%') and public.save_kst_date(claimed_at) < p_today - 7
       or tx_id like 'msn:w:%' and public.save_kst_date(claimed_at) < p_today - 14);
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- ---------- 지표: 그날 받은 일일 임무 수, 일일 상자 받음(docs/missions.md 8장) ----------
alter table public.player_days add column missions int not null default 0;
alter table public.player_days add column d_chest boolean not null default false;

-- 20261204000000_metrics_visit.sql과 같고 missions(큰 값)·dChest(한 번 true면 true)를 더함. 시그니처 그대로라 replace.
-- 고침: floors가 JSON null(metricsOf가 층 기록 없는 날 보냄)이면 SQL null로 - 같은 날 두 번째 묶음에서
-- metrics_floors_max가 jsonb_object_keys(null 스칼라)로 실패해 그 묶음이 통째로 버려지던 것.
create or replace function public.metrics_put(p_player uuid, p_build int, p_metrics jsonb, p_visit boolean default false)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_platform text;
  p_m jsonb := p_metrics;
  v_tut text := p_m ->> 'tutorial';
  e jsonb;
  v_msg text;
  v_stack text;
  v_hash text;
begin
  select platform into v_platform from public.players where id = p_player;
  if not found then return; end if;
  if p_visit or p_m is null or jsonb_typeof(p_m) = 'null' then
    insert into public.player_days (player_id, day, platform, app_build, sessions)
    values (p_player, public.save_kst_date(now()), v_platform, p_build, 1)
    on conflict (player_id, day) do nothing;
  end if;
  if p_m is null or jsonb_typeof(p_m) = 'null' then return; end if;
  insert into public.player_days as d (player_id, day, platform, app_build, sessions, play_sec, clears, fails, best_floor, ads, floors,
                                       missions, d_chest)
  values (p_player, (p_m ->> 'day')::date, v_platform, p_build, (p_m ->> 'sessions')::int, (p_m ->> 'playSec')::int,
          (p_m ->> 'clears')::int, (p_m ->> 'fails')::int, (p_m ->> 'bestFloor')::int, (p_m ->> 'ads')::int, nullif(p_m -> 'floors', 'null'::jsonb),
          coalesce((p_m ->> 'missions')::int, 0), coalesce((p_m ->> 'dChest')::boolean, false))
  on conflict (player_id, day) do update set
    platform = excluded.platform, app_build = excluded.app_build,
    sessions = greatest(d.sessions, excluded.sessions), play_sec = greatest(d.play_sec, excluded.play_sec),
    clears = greatest(d.clears, excluded.clears), fails = greatest(d.fails, excluded.fails),
    best_floor = greatest(d.best_floor, excluded.best_floor), ads = greatest(d.ads, excluded.ads),
    floors = public.metrics_floors_max(d.floors, excluded.floors),
    missions = greatest(d.missions, excluded.missions), d_chest = d.d_chest or excluded.d_chest;

  update public.players set
    best_floor = greatest(coalesce(best_floor, 0), (p_m ->> 'bestFloor')::int),
    tutorial_skipped = case when tutorial_done_at is null and v_tut is not null then v_tut = 'skipped' else tutorial_skipped end,
    tutorial_done_at = case when tutorial_done_at is null and v_tut is not null then now() else tutorial_done_at end
   where id = p_player;

  for e in select x from jsonb_array_elements(coalesce(p_m -> 'errors', '[]'::jsonb)) x loop
    v_msg := e ->> 'message';
    v_stack := e ->> 'stack';
    v_hash := md5(v_msg || E'\n' || split_part(coalesce(v_stack, ''), E'\n', 1));
    update public.client_errors set count = count + 1, players = players + 1, platform = v_platform, app_build = p_build, last_at = now()
     where hash = v_hash;
    if not found and (select count(*) from public.client_errors) < public.metrics_conf('errorRows') then
      insert into public.client_errors (hash, message, stack, platform, app_build, first_build)
      values (v_hash, v_msg, v_stack, v_platform, p_build, p_build)
      on conflict (hash) do update set count = public.client_errors.count + 1, players = public.client_errors.players + 1, last_at = now();
    end if;
  end loop;
end $$;

revoke all on function public.mission_claim(uuid, text, jsonb, jsonb, date, text, int), public.claims_prune(date)
  from public, anon, authenticated;
grant execute on function public.mission_claim(uuid, text, jsonb, jsonb, date, text, int) to service_role;

-- 매일 19:20 UTC = 04:20 KST(metrics-nightly 10분 뒤). pg_cron이 없는 곳(테스트용 PGlite)은 건너뛴다.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('claims-prune', '20 19 * * *', $c$select public.claims_prune()$c$);
  end if;
end $$;
