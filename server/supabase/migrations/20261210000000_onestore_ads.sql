-- 원스토어 웹 보상형 광고(docs/onestore-web.md §7, _shared/onestore_ads.ts). ad_views(AdMob SSV 기록)에 원스토어 요청 줄을 같이 둔다:
-- transaction_id = 'os:' || request_id. 상태 pending(ad-request) -> confirmed(onestore-ad-callback) -> claimed(기기 ad-claim) | mailed(sweep).
-- claimed와 mailed는 같은 confirmed 줄에서 한 번만 바뀐다(아래 두 함수의 조건부 update) - 기기 지급과 우편이 둘 다 나갈 수 없다.
alter table public.ad_views
  add column request_id text unique,
  add column kind text,                 -- revive | shop | mine
  add column status text check (status in ('pending', 'confirmed', 'claimed', 'mailed')),
  add column bundle jsonb,              -- 서버가 아는 보상(shop만) - 우편 대체 지급용
  add column confirmed_at timestamptz,
  add column claimed_at timestamptz;
create index ad_views_player_kind_idx on public.ad_views (player_id, kind, at) where request_id is not null;

-- 기기: 확인된 내 요청 -> claimed. 한 번만(두 번째는 null). { txId, bundle, kind }.
create function public.onestore_ad_claim(p_player uuid, p_request text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v public.ad_views;
begin
  update public.ad_views set status = 'claimed', claimed_at = now()
   where request_id = p_request and player_id = p_player and status = 'confirmed'
  returning * into v;
  if not found then
    select * into v from public.ad_views where request_id = p_request and player_id = p_player;
    if not found then return jsonb_build_object('ok', false, 'reason', 'notFound'); end if;
    return jsonb_build_object('ok', false, 'reason', case v.status when 'pending' then 'notYet' else 'already' end);
  end if;
  return jsonb_build_object('ok', true, 'txId', 'ad:os:' || v.request_id, 'kind', v.kind, 'bundle', v.bundle);
end $$;

-- 크론: 확인됐는데 p_after 넘게 기기가 안 받아 간 보상 -> 우편(confirmed -> mailed). 보낸 수.
create function public.onestore_ad_mail_due(p_after interval default interval '2 minutes')
returns int language sql security invoker set search_path = '' as $$
  with due as (
    update public.ad_views set status = 'mailed'
     where status = 'confirmed' and bundle is not null and player_id is not null and confirmed_at < now() - p_after
    returning player_id, bundle
  ), sent as (
    insert into public.mail (player_id, title_ko, title_en, bundle, expires_at)
    select player_id, '광고 보상', 'Ad reward', bundle, now() + interval '30 days' from due
    returning 1
  )
  select count(*)::int from sent;
$$;

revoke all on function public.onestore_ad_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.onestore_ad_claim(uuid, text) to service_role;
revoke all on function public.onestore_ad_mail_due(interval) from public, anon, authenticated;
grant execute on function public.onestore_ad_mail_due(interval) to service_role;

-- 5분마다 우편 대체 지급(기기 폴링 10초 + 여유 2분).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    perform cron.schedule('onestore-ads-mail', '*/5 * * * *', $c$select public.cron_call('onestoreAds')$c$);
  end if;
end $$;
