-- 원스토어 웹 미지급 결제 우편 안전장치(docs/onestore-web.md §5-1). 2026-12-10 검증: 서버는 PNS로 verified인데 기기가
-- 끝내 받아 가지 않아 환불된 결제가 있었다. 광고 보상(20261210000000_onestore_ads.sql)과 같은 방식으로 기기 지급과 우편 중
-- 한쪽만 나가게 한다:
--   기기: iap-verify가 ok를 돌려주기 직전에 iap_claim -> claimed_at(처음 한 번). mailed_at이 있으면 'mailed'(기기는 주지 않는다).
--   크론: verified이고 claimed_at·mailed_at이 없고 30분 지난 다이아 상품만 onestore_web_mail_one -> 같은 조건부 update로 mailed_at·granted.
-- 두 함수 모두 같은 줄을 조건부로 바꾸므로(claimed_at is null / mailed_at is null) 둘 다 이기는 경우가 없다.
alter table public.purchases
  add column claimed_at timestamptz, -- 기기가 지급하려고 iap-verify ok를 받은 첫 시각(onestore_web만)
  add column mailed_at timestamptz;  -- 기기 대신 우편으로 보낸 시각

-- 기기 지급 직전(iap-verify). 'ok' | 'mailed'(이미 우편으로 감) | 'notFound'(내 verified·granted 줄 없음).
create function public.iap_claim(p_player uuid, p_store text, p_order_id text)
returns text language plpgsql security invoker set search_path = '' as $$
begin
  update public.purchases set claimed_at = coalesce(claimed_at, now())
   where store = p_store and order_id = p_order_id and player_id = p_player
     and status in ('verified', 'granted') and mailed_at is null;
  if found then return 'ok'; end if;
  if exists (select 1 from public.purchases where store = p_store and order_id = p_order_id and player_id = p_player and mailed_at is not null) then
    return 'mailed';
  end if;
  return 'notFound';
end $$;

-- 크론 한 건: 아직 기기가 claim하지 않은 verified 줄이면 우편 1통 + granted(mailed_at). 보냈으면 true.
-- bundle은 서버 products.json grant(첫 구매 2배는 기기 저장에만 있어 반영 못 함).
create function public.onestore_web_mail_one(p_id bigint, p_after interval, p_bundle jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_player uuid;
begin
  update public.purchases
     set mailed_at = now(), granted_at = now(), granted_bundle = p_bundle, status = 'granted'
   where id = p_id and store = 'onestore_web' and status = 'verified' and claimed_at is null and mailed_at is null
     and player_id is not null and verified_at < now() - p_after
  returning player_id into v_player;
  if not found then return false; end if;
  insert into public.mail (player_id, title_ko, title_en, bundle, expires_at)
  values (v_player, '결제 아이템', 'Purchased item', p_bundle, now() + interval '30 days');
  return true;
end $$;

revoke all on function public.iap_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.iap_claim(uuid, text, text) to service_role;
revoke all on function public.onestore_web_mail_one(bigint, interval, jsonb) from public, anon, authenticated;
grant execute on function public.onestore_web_mail_one(bigint, interval, jsonb) to service_role;

-- 10분마다(30분 지난 것만 보낸다).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    perform cron.schedule('onestore-web-mail', '*/10 * * * *', $c$select public.cron_call('onestoreWebMail')$c$);
  end if;
end $$;
