-- 옛 앱에 새 보상이 가지 않게(docs/app-update.md §4-3·§12). 우편·이벤트·바로 지급 claims에 min_build - 요청을 보낸 기기의
-- 빌드(요청 body.appBuild, 없는 옛 앱 = 0 - 함수 인자 p_build)가 이보다 낮으면 목록에서 빼고 받기도 거절(updateRequired).
-- players.app_build는 관리자 분포 통계용(판정에 안 씀 - 한 계정을 여러 기기에서 쓰면 마지막 hello 기기가 되므로).
-- 지급 기록은 그대로 남아 업데이트 뒤에 받는다. 결제(purchases·iap-verify·iap-granted)는 건드리지 않는다.

alter table public.mail         add column min_build int check (min_build between 0 and 1000000);
alter table public.events       add column min_build int check (min_build between 0 and 1000000);
alter table public.claims       add column min_build int check (min_build between 0 and 1000000);
alter table public.admin_grants add column min_build int;
alter table public.saves        add column app_build int; -- save-put이 올린 기기 빌드(§5-4: 더 새 빌드의 세이브는 옛 앱이 안 불러옴)

-- ---------- 받기: 빌드 검사(p_build = 요청 기기 빌드, 인자 없음 = 0) ----------
drop function public.mail_claim(uuid, bigint);
create function public.mail_claim(p_player uuid, p_mail bigint, p_build int default 0)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  m public.mail;
  v_tx text := 'mail:' || p_mail;
begin
  select * into m from public.mail
   where id = p_mail and (player_id is null or player_id = p_player)
     and (expires_at is null or expires_at > now()) and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'notFound'); end if;
  if m.min_build is not null and coalesce(p_build, 0) < m.min_build then
    return jsonb_build_object('ok', false, 'reason', 'updateRequired');
  end if;
  insert into public.claims (player_id, tx_id, kind, bundle) values (p_player, v_tx, 'mail', m.bundle);
  return jsonb_build_object('ok', true, 'txId', v_tx, 'bundle', m.bundle);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'already');
end $$;

-- 순서: banned -> notFound -> notStarted -> expired -> platform -> updateRequired -> already (20261128010000_events.sql + 빌드)
drop function public.event_claim(uuid, text);
create function public.event_claim(p_player uuid, p_event text, p_build int default 0)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_banned boolean;
  v_platform text;
  e public.events;
  v_tx text := 'event:' || p_event;
begin
  select banned, platform into v_banned, v_platform from public.players where id = p_player;
  if coalesce(v_banned, false) then return jsonb_build_object('ok', false, 'reason', 'banned'); end if;
  select * into e from public.events where id = p_event;
  if not found or not e.enabled or e.kind <> 'claim' then return jsonb_build_object('ok', false, 'reason', 'notFound'); end if;
  if e.starts_at is not null and now() < e.starts_at then return jsonb_build_object('ok', false, 'reason', 'notStarted'); end if;
  if e.ends_at is not null and e.ends_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if e.platforms is not null and (v_platform is null or not v_platform = any(e.platforms)) then
    return jsonb_build_object('ok', false, 'reason', 'platform');
  end if;
  if e.min_build is not null and coalesce(p_build, 0) < e.min_build then
    return jsonb_build_object('ok', false, 'reason', 'updateRequired');
  end if;
  if exists (select 1 from public.claims where player_id = p_player and tx_id = v_tx) then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;
  insert into public.claims (player_id, tx_id, kind, bundle) values (p_player, v_tx, 'event', e.bundle);
  return jsonb_build_object('ok', true, 'txId', v_tx, 'bundle', e.bundle,
                            'title', jsonb_build_object('ko', e.title_ko, 'en', e.title_en));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'already');
end $$;

-- 목록: 요청 기기 빌드로 받을 수 없는 이벤트는 뺀다.
drop function public.event_list(uuid);
create function public.event_list(p_player uuid, p_build int default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'kind', e.kind,
      'title', jsonb_build_object('ko', e.title_ko, 'en', e.title_en),
      'body', jsonb_build_object('ko', e.body_ko, 'en', e.body_en),
      'banner', e.banner, 'bannerUrl', e.banner_url, 'bundle', e.bundle,
      'startsAt', (extract(epoch from e.starts_at) * 1000)::bigint,
      'endsAt', (extract(epoch from e.ends_at) * 1000)::bigint,
      'claimed', exists (select 1 from public.claims c where c.player_id = p_player and c.tx_id = 'event:' || e.id))
    order by e.sort, e.starts_at nulls first, e.id), '[]'::jsonb)
    from public.events e
   where e.enabled
     and (e.starts_at is null or e.starts_at <= now())
     and (e.ends_at is null or now() < e.ends_at)
     and (e.platforms is null or (select p.platform from public.players p where p.id = p_player) = any(e.platforms))
     and (e.min_build is null or coalesce(p_build, 0) >= e.min_build);
$$;

-- ---------- 관리자 지급: p_min_build (20261202000000_mail_notice.sql + min_build) ----------
drop function public.admin_grant(uuid, uuid, text, uuid[], jsonb, text, text, timestamptz, text, text, text);
create function public.admin_grant(p_admin uuid, p_request uuid, p_mode text, p_players uuid[], p_bundle jsonb,
  p_title_ko text, p_title_en text, p_expires timestamptz, p_reason text, p_note text, p_ip text default null,
  p_min_build int default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prev jsonb := public.admin_audit_prev(p_request);
  v_ids uuid[];
  v_missing uuid[];
  v_id bigint;
  v_tko text := coalesce(nullif(p_title_ko, ''), '운영자 선물');
  v_ten text := coalesce(nullif(p_title_en, ''), 'A gift from the team');
  v_exp timestamptz := coalesce(p_expires, now() + interval '30 days');
  r jsonb;
begin
  if prev is not null then return prev; end if;
  if p_mode is null or p_mode not in ('mail', 'direct') then return jsonb_build_object('ok', false, 'reason', 'badMode'); end if;
  if not (p_bundle is not distinct from '{}'::jsonb and p_mode = 'mail') and not coalesce(public.admin_bundle_ok(p_bundle), false) then return jsonb_build_object('ok', false, 'reason', 'badBundle'); end if;
  if p_min_build is not null and (p_min_build < 0 or p_min_build > 1000000) then return jsonb_build_object('ok', false, 'reason', 'badRequest'); end if;
  select array_agg(distinct x) into v_ids from unnest(p_players) x where x is not null;
  if v_ids is null or cardinality(v_ids) > 200 then return jsonb_build_object('ok', false, 'reason', 'badPlayers'); end if;
  select array_agg(x) into v_missing from unnest(v_ids) x where not exists (select 1 from public.players p where p.id = x);
  if v_missing is not null then
    return jsonb_build_object('ok', false, 'reason', 'missing', 'missing', to_jsonb(v_missing));
  end if;

  insert into public.admin_grants (admin_id, mode, bundle, reason, note, title_ko, title_en, expires_at, player_ids, count, min_build)
  values (p_admin, p_mode, p_bundle, p_reason, p_note,
          case when p_mode = 'mail' then v_tko end, case when p_mode = 'mail' then v_ten end,
          case when p_mode = 'mail' then v_exp end, v_ids, cardinality(v_ids), p_min_build)
  returning id into v_id;
  if p_mode = 'mail' then
    insert into public.mail (player_id, title_ko, title_en, bundle, expires_at, grant_id, min_build)
    select x, v_tko, v_ten, p_bundle, v_exp, v_id, p_min_build from unnest(v_ids) x;
  else
    insert into public.claims (player_id, tx_id, kind, bundle, min_build)
    select x, 'admin:' || v_id, 'admin', p_bundle, p_min_build from unnest(v_ids) x;
  end if;
  r := jsonb_build_object('ok', true, 'grantId', v_id, 'mode', p_mode, 'count', cardinality(v_ids));
  insert into public.admin_audit (admin_id, action, target_player, target, request_id, reason, after, ip)
  values (p_admin, 'grant.send', case when cardinality(v_ids) = 1 then v_ids[1] end, 'grant:' || v_id, p_request,
          p_reason, r || jsonb_build_object('bundle', p_bundle, 'players', to_jsonb(v_ids), 'minBuild', p_min_build), p_ip);
  return r || jsonb_build_object('bundle', p_bundle, 'players', to_jsonb(v_ids));
end $$;

drop function public.admin_broadcast(uuid, uuid, jsonb, text, text, timestamptz, text, text);
create function public.admin_broadcast(p_admin uuid, p_request uuid, p_bundle jsonb, p_title_ko text, p_title_en text,
  p_expires timestamptz, p_reason text, p_ip text default null, p_min_build int default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prev jsonb := public.admin_audit_prev(p_request);
  v_id bigint;
  v_mail bigint;
  v_tko text := coalesce(nullif(p_title_ko, ''), '운영자 선물');
  v_ten text := coalesce(nullif(p_title_en, ''), 'A gift from the team');
  v_exp timestamptz := coalesce(p_expires, now() + interval '30 days');
  r jsonb;
begin
  if prev is not null then return prev; end if;
  if p_bundle is distinct from '{}'::jsonb and not coalesce(public.admin_bundle_ok(p_bundle), false) then return jsonb_build_object('ok', false, 'reason', 'badBundle'); end if;
  if p_min_build is not null and (p_min_build < 0 or p_min_build > 1000000) then return jsonb_build_object('ok', false, 'reason', 'badRequest'); end if;
  perform pg_advisory_xact_lock(hashtext('admin-broadcast'));
  if (select count(*) from public.admin_grants
       where player_ids is null and public.save_kst_date(at) = public.save_kst_date(now())) >= 3 then
    return jsonb_build_object('ok', false, 'reason', 'dailyLimit');
  end if;
  insert into public.admin_grants (admin_id, mode, bundle, reason, title_ko, title_en, expires_at, min_build)
  values (p_admin, 'mail', p_bundle, p_reason, v_tko, v_ten, v_exp, p_min_build) returning id into v_id;
  insert into public.mail (player_id, title_ko, title_en, bundle, expires_at, grant_id, min_build)
  values (null, v_tko, v_ten, p_bundle, v_exp, v_id, p_min_build) returning id into v_mail;
  r := jsonb_build_object('ok', true, 'grantId', v_id, 'mailId', v_mail);
  insert into public.admin_audit (admin_id, action, target, request_id, reason, after, ip)
  values (p_admin, 'mail.broadcast', 'grant:' || v_id, p_request, p_reason, r || jsonb_build_object('bundle', p_bundle, 'minBuild', p_min_build), p_ip);
  return r;
end $$;

revoke all on function public.mail_claim(uuid, bigint, int), public.event_claim(uuid, text, int), public.event_list(uuid, int),
  public.admin_grant(uuid, uuid, text, uuid[], jsonb, text, text, timestamptz, text, text, text, int),
  public.admin_broadcast(uuid, uuid, jsonb, text, text, timestamptz, text, text, int) from public, anon, authenticated;
grant execute on function public.mail_claim(uuid, bigint, int), public.event_claim(uuid, text, int), public.event_list(uuid, int),
  public.admin_grant(uuid, uuid, text, uuid[], jsonb, text, text, timestamptz, text, text, text, int),
  public.admin_broadcast(uuid, uuid, jsonb, text, text, timestamptz, text, text, int) to service_role;
