-- mission_claim: 이미 있는 줄이 아직 기기 지급 확인 전(granted_at null)이면 already 대신 granted에 그 줄을 다시 넣는다
-- (첫 응답이 끊긴 기기가 다시 받기를 누른 경우 - claims-pending을 기다리지 않고 바로 받는다). 20261205000000은 이미 push돼 여기서 바꾼다.
-- 시그니처 그대로라 replace(권한 유지).

create or replace function public.mission_claim(p_player uuid, p_kind text, p_key jsonb, p_conf jsonb,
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
  v_old jsonb;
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
    -- 목록 안 중복 = already. 줄마다 따로라 한 줄이 막혀도 나머지는 받는다.
    if granted @> jsonb_build_array(jsonb_build_object('txId', v_tx)) then
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'already');
      continue;
    end if;
    insert into public.claims (player_id, tx_id, kind, bundle, min_build)
    values (p_player, v_tx, case when p_kind = 'ach' then 'ach' else 'msn' end, v_bundle, v_min)
    on conflict (player_id, tx_id) do nothing;
    if found then
      granted := granted || jsonb_build_object('txId', v_tx, 'bundle', v_bundle);
      continue;
    end if;
    -- 이미 있는 줄: 기기 지급 확인 전(granted_at null)이면 그 줄(처음 bundle 그대로)을 다시 granted로 - 응답이 끊겨 못 받은 경우.
    -- 기기는 txId로 받으니 두 번 들어가지 않는다. 확인까지 끝났으면 already.
    select c.bundle into v_old from public.claims c where c.player_id = p_player and c.tx_id = v_tx and c.granted_at is null;
    if found then
      granted := granted || jsonb_build_object('txId', v_tx, 'bundle', v_old);
    else
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'already');
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'granted', granted, 'rejected', rejected);
end $$;
