-- 지표: hello는 묶음과 상관없이 항상 오늘 접속을 기록(docs/metrics.md §3). 어제 묶음을 실은 hello가 오늘 줄을 안 만들어
-- 짧은 D1 복귀(save-put 전에 끔)가 빠지던 것. 20261203000000은 이미 push돼 여기서 바꾼다.
-- 인자 추가 = 새 함수라 옛 것을 지운다. p_visit 기본값 false - 새 Edge 배포 전 옛 3인자 호출도 그대로 돈다.
drop function public.metrics_put(uuid, int, jsonb);

create function public.metrics_put(p_player uuid, p_build int, p_metrics jsonb, p_visit boolean default false)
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
  -- hello(p_visit) = 묶음과 상관없이 오늘(KST) 접속 먼저. 묶음 null만 온 옛 호출(p_visit 없음)도 hello였으므로 같이.
  if p_visit or p_m is null or jsonb_typeof(p_m) = 'null' then
    insert into public.player_days (player_id, day, platform, app_build, sessions)
    values (p_player, public.save_kst_date(now()), v_platform, p_build, 1)
    on conflict (player_id, day) do nothing;
  end if;
  if p_m is null or jsonb_typeof(p_m) = 'null' then return; end if;
  insert into public.player_days as d (player_id, day, platform, app_build, sessions, play_sec, clears, fails, best_floor, ads, floors)
  values (p_player, (p_m ->> 'day')::date, v_platform, p_build, (p_m ->> 'sessions')::int, (p_m ->> 'playSec')::int,
          (p_m ->> 'clears')::int, (p_m ->> 'fails')::int, (p_m ->> 'bestFloor')::int, (p_m ->> 'ads')::int, p_m -> 'floors')
  on conflict (player_id, day) do update set
    platform = excluded.platform, app_build = excluded.app_build,
    sessions = greatest(d.sessions, excluded.sessions), play_sec = greatest(d.play_sec, excluded.play_sec),
    clears = greatest(d.clears, excluded.clears), fails = greatest(d.fails, excluded.fails),
    best_floor = greatest(d.best_floor, excluded.best_floor), ads = greatest(d.ads, excluded.ads),
    floors = public.metrics_floors_max(d.floors, excluded.floors);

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
    -- 줄 수 상한: 다 차면 새 해시는 버린다(있는 줄은 위에서 count만 올림).
    if not found and (select count(*) from public.client_errors) < public.metrics_conf('errorRows') then
      insert into public.client_errors (hash, message, stack, platform, app_build, first_build)
      values (v_hash, v_msg, v_stack, v_platform, p_build, p_build)
      on conflict (hash) do update set count = public.client_errors.count + 1, players = public.client_errors.players + 1, last_at = now();
    end if;
  end loop;
end $$;

revoke all on function public.metrics_put(uuid, int, jsonb, boolean) from public, anon, authenticated;
