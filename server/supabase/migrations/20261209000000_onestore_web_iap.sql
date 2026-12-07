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

-- Sandbox(검증 서버) 결제는 매출 집계에서 뺀다: 원스토어 웹 = raw._env 'test'(iap-verify가 답한 환경을 남김),
-- 안드로이드 원스토어 = order_id(purchaseToken)가 SANDBOX로 시작(테스트 결제 토큰, _shared/onestore.ts oneEnvOf).
-- v_sales_daily(관리자 매출 표·대시보드 오늘/7일 매출)와 지표 daily_kpi(revenue·payers). 결제 목록·플레이어 상세에는 그대로 보인다.
create or replace view public.v_sales_daily with (security_invoker = true) as
  select store, (purchased_at at time zone 'Asia/Seoul')::date as kst_date, count(*) as n, sum(price_krw) as krw
    from public.purchases
   where status in ('verified', 'granted') and coalesce(raw ->> '_env', '') <> 'test'
     and not (store = 'onestore' and order_id like 'SANDBOX%')
   group by 1, 2
   order by 2 desc, 1;

-- metrics_nightly: 20261203000000_metrics.sql 본문 그대로 + 매출 줄에 Sandbox 제외(웹·안드로이드 원스토어), 매출 플랫폼 onestore_web -> onestore-web(players.platform과 같은 칸).
create or replace function public.metrics_nightly(p_today date default public.save_kst_date(now()))
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_floor_cut date := p_today - public.metrics_conf('floorDays');
  n_floors int;
  n_days int;
  n_errors int;
begin
  -- 1. 오래된 floors -> floor_weeks(제외 대상은 더하지 않고 비우기만)
  insert into public.floor_weeks as w (week, floor, clears, fails, players)
  select date_trunc('week', d.day::timestamp)::date, f.key::int, sum((f.value ->> 0)::int), sum((f.value ->> 1)::int), count(*)
    from public.player_days d
    join public.metrics_players p on p.id = d.player_id
    cross join lateral jsonb_each(d.floors) f
   where d.day <= v_floor_cut and d.floors is not null
   group by 1, 2
  on conflict (week, floor) do update set
    clears = w.clears + excluded.clears, fails = w.fails + excluded.fails, players = w.players + excluded.players;
  update public.player_days set floors = null where day <= v_floor_cut and floors is not null;
  get diagnostics n_floors = row_count;

  -- 2. 최근 31일 코호트 다시 계산. Dn = 설치일+n에 player_days 줄이 있는 사람 수, 그날이 아직 안 끝났으면 null.
  delete from public.cohort_days where cohort_day >= p_today - 31;
  insert into public.cohort_days (cohort_day, platform, installs, d1, d3, d7, d14, d30)
  select c.day, c.platform, count(*),
         case when c.day + 1 < p_today then count(*) filter (where c.n1) end,
         case when c.day + 3 < p_today then count(*) filter (where c.n3) end,
         case when c.day + 7 < p_today then count(*) filter (where c.n7) end,
         case when c.day + 14 < p_today then count(*) filter (where c.n14) end,
         case when c.day + 30 < p_today then count(*) filter (where c.n30) end
    from (select x.day, x.platform,
                 exists (select 1 from public.player_days pd where pd.player_id = x.id and pd.day = x.day + 1) n1,
                 exists (select 1 from public.player_days pd where pd.player_id = x.id and pd.day = x.day + 3) n3,
                 exists (select 1 from public.player_days pd where pd.player_id = x.id and pd.day = x.day + 7) n7,
                 exists (select 1 from public.player_days pd where pd.player_id = x.id and pd.day = x.day + 14) n14,
                 exists (select 1 from public.player_days pd where pd.player_id = x.id and pd.day = x.day + 30) n30
            from (select p.id, coalesce(p.platform, '?') platform, public.save_kst_date(p.created_at) as day
                    from public.metrics_players p) x
           where x.day >= p_today - 31 and x.day < p_today) c
   group by c.day, c.platform;

  -- 3. daily_kpi(어제·그제). 매출 플랫폼 = 결제 store(play -> android).
  delete from public.daily_kpi where day >= p_today - 2 and day < p_today;
  insert into public.daily_kpi (day, platform, dau, new, play_sec_avg, sessions_avg, payers, revenue)
  select day, platform, sum(dau)::int, sum(nw)::int, round(sum(ps) / nullif(sum(dau), 0))::int,
         round(sum(ss)::numeric / nullif(sum(dau), 0), 2), sum(payers)::int, sum(rev)::int
    from (
      select d.day, coalesce(d.platform, '?') platform, count(*) dau, 0 nw, sum(d.play_sec) ps, sum(d.sessions) ss, 0 payers, 0 rev
        from public.player_days d join public.metrics_players p on p.id = d.player_id
       where d.day >= p_today - 2 and d.day < p_today
       group by 1, 2
      union all
      select public.save_kst_date(p.created_at), coalesce(p.platform, '?'), 0, count(*), 0, 0, 0, 0
        from public.metrics_players p
       where public.save_kst_date(p.created_at) >= p_today - 2 and public.save_kst_date(p.created_at) < p_today
       group by 1, 2
      union all
      select public.save_kst_date(u.purchased_at), case u.store when 'play' then 'android' when 'onestore_web' then 'onestore-web' else u.store end, 0, 0, 0, 0,
             count(distinct u.player_id), coalesce(sum(u.price_krw), 0)
        from public.purchases u
       where u.status in ('verified', 'granted') and u.store <> 'dev'
         and coalesce(u.raw ->> '_env', '') <> 'test' -- 원스토어 웹 Sandbox 결제
         and not (u.store = 'onestore' and u.order_id like 'SANDBOX%') -- 안드로이드 원스토어 Sandbox 결제
         and public.save_kst_date(u.purchased_at) >= p_today - 2 and public.save_kst_date(u.purchased_at) < p_today
         and (u.player_id is null or exists (select 1 from public.metrics_players m where m.id = u.player_id))
       group by 1, 2
    ) s
   group by day, platform;

  -- 4. 보관 기간
  delete from public.player_days where day < p_today - public.metrics_conf('days');
  get diagnostics n_days = row_count;
  delete from public.client_errors where public.save_kst_date(last_at) < p_today - public.metrics_conf('errorDays');
  get diagnostics n_errors = row_count;
  return jsonb_build_object('ok', true, 'floorsMoved', n_floors, 'daysDeleted', n_days, 'errorsDeleted', n_errors);
end $$;
