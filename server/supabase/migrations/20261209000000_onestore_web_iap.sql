-- 원스토어 웹 결제(docs/onestore-web.md §5): purchases.store = 'onestore_web'(order_id = purchaseToken, 안드로이드 원스토어와 같게).
-- 마켓 콘솔·문의용 주문 번호(store_order_ref)는 원스토어 두 앱 모두 purchaseId(raw에서).
alter table public.purchases alter column store_order_ref
  set expression as (case when store in ('onestore', 'onestore_web') then raw ->> 'purchaseId' else order_id end);

-- 미확인 구매 마무리 + 웹 환불 조회: 하루 2번(3일 자동 취소 전에 두 번 이상 돈다).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    perform cron.schedule('onestore-web', '17 3,15 * * *', $c$select public.cron_call('onestoreWeb')$c$);
  end if;
end $$;
