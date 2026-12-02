-- 공지 우편: 번들 {} = 보상 없는 공지(우편 방식만). admin_grant·admin_broadcast는 20261116000000_admin.sql과 같고 번들 검사 줄만 바뀐다.
-- create or replace라 기존 revoke/grant(service_role만)는 그대로 남는다. admin_bundle_ok는 그대로({} 거절) - 미리보기·바로 지급용.
-- 결과 { ok, grantId, mode, count } | { ok:false, reason: badBundle|badMode|badPlayers|missing(+missing[]) }.
create or replace function public.admin_grant(p_admin uuid, p_request uuid, p_mode text, p_players uuid[], p_bundle jsonb,
  p_title_ko text, p_title_en text, p_expires timestamptz, p_reason text, p_note text, p_ip text default null)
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
  select array_agg(distinct x) into v_ids from unnest(p_players) x where x is not null;
  if v_ids is null or cardinality(v_ids) > 200 then return jsonb_build_object('ok', false, 'reason', 'badPlayers'); end if;
  select array_agg(x) into v_missing from unnest(v_ids) x where not exists (select 1 from public.players p where p.id = x);
  if v_missing is not null then
    return jsonb_build_object('ok', false, 'reason', 'missing', 'missing', to_jsonb(v_missing));
  end if;

  insert into public.admin_grants (admin_id, mode, bundle, reason, note, title_ko, title_en, expires_at, player_ids, count)
  values (p_admin, p_mode, p_bundle, p_reason, p_note,
          case when p_mode = 'mail' then v_tko end, case when p_mode = 'mail' then v_ten end,
          case when p_mode = 'mail' then v_exp end, v_ids, cardinality(v_ids))
  returning id into v_id;
  if p_mode = 'mail' then
    insert into public.mail (player_id, title_ko, title_en, bundle, expires_at, grant_id)
    select x, v_tko, v_ten, p_bundle, v_exp, v_id from unnest(v_ids) x;
  else
    insert into public.claims (player_id, tx_id, kind, bundle)
    select x, 'admin:' || v_id, 'admin', p_bundle from unnest(v_ids) x;
  end if;
  r := jsonb_build_object('ok', true, 'grantId', v_id, 'mode', p_mode, 'count', cardinality(v_ids));
  insert into public.admin_audit (admin_id, action, target_player, target, request_id, reason, after, ip)
  values (p_admin, 'grant.send', case when cardinality(v_ids) = 1 then v_ids[1] end, 'grant:' || v_id, p_request,
          p_reason, r || jsonb_build_object('bundle', p_bundle, 'players', to_jsonb(v_ids)), p_ip);
  return r || jsonb_build_object('bundle', p_bundle, 'players', to_jsonb(v_ids));
end $$;

create or replace function public.admin_broadcast(p_admin uuid, p_request uuid, p_bundle jsonb, p_title_ko text, p_title_en text,
  p_expires timestamptz, p_reason text, p_ip text default null)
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
  perform pg_advisory_xact_lock(hashtext('admin-broadcast'));
  if (select count(*) from public.admin_grants
       where player_ids is null and public.save_kst_date(at) = public.save_kst_date(now())) >= 3 then
    return jsonb_build_object('ok', false, 'reason', 'dailyLimit');
  end if;
  insert into public.admin_grants (admin_id, mode, bundle, reason, title_ko, title_en, expires_at)
  values (p_admin, 'mail', p_bundle, p_reason, v_tko, v_ten, v_exp) returning id into v_id;
  insert into public.mail (player_id, title_ko, title_en, bundle, expires_at, grant_id)
  values (null, v_tko, v_ten, p_bundle, v_exp, v_id) returning id into v_mail;
  r := jsonb_build_object('ok', true, 'grantId', v_id, 'mailId', v_mail);
  insert into public.admin_audit (admin_id, action, target, request_id, reason, after, ip)
  values (p_admin, 'mail.broadcast', 'grant:' || v_id, p_request, p_reason, r || jsonb_build_object('bundle', p_bundle), p_ip);
  return r;
end $$;
