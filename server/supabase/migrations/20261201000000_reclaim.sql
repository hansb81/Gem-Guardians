-- 환불 회수(docs/server.md §7-1): 기기가 회수한 결과와 자동 회수 제외(일부 환불).
alter table public.purchases
  add column reclaim jsonb,                                -- 기기 inventory.reclaim delta(short = 이미 써서 못 뺀 양)
  add column reclaimed_at timestamptz,
  add column reclaim_skip boolean not null default false;  -- true = 환불돼도 자동 회수 안 함

-- 이 기능 전의 환불(테스트 주문)은 소급 회수하지 않는다.
update public.purchases set reclaim_skip = true where status = 'refunded';

-- 원스토어 환불 조회: 하루 1회 -> 매시 7분.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    perform cron.schedule('onestore-voided', '7 * * * *', $c$select public.cron_call('onestore')$c$);
  end if;
end $$;
