-- 지표 수집 A단계(docs/metrics.md §2, §4). hello·save-put이 body.metrics를 metrics_put으로 저장하고(_shared/metrics.ts),
-- 밤 정리 metrics_nightly(pg_cron 04:10 KST)가 합계 표로 줄인다. 관리자 지표 탭은 admin_metrics_*.
-- 권한은 다른 운영 표와 같다: RLS 켜고 anon·authenticated 권한 없음, Edge Function(service_role)만.

-- ---------- 보관 설정(한곳) ----------
-- days = player_days 보관일, floorDays = floors를 floor_weeks로 옮기는 나이, errorRows = client_errors 최대 줄 수,
-- errorDays = 이만큼 안 나온 오류 삭제. DAU가 커지면(§6) 이 함수만 다시 만든다.
create function public.metrics_conf(k text)
returns int language sql immutable set search_path = '' as $$
  select (jsonb_build_object('days', 120, 'floorDays', 8, 'errorRows', 2000, 'errorDays', 90) ->> k)::int;
$$;

-- ---------- 표 ----------
alter table public.players add column tutorial_done_at timestamptz;   -- 튜토리얼 완료(건너뛰기 포함)
alter table public.players add column tutorial_skipped boolean;       -- 완료가 건너뛰기였나
alter table public.players add column best_floor int;                 -- 마지막으로 받은 최고 층(metrics.bestFloor)
alter table public.players add column metrics_excluded boolean not null default false; -- 쑹·테스터 기기 제외

create table public.player_days (
  player_id  uuid not null references public.players on delete cascade,
  day        date not null,                 -- KST
  platform   text,                          -- 그날 마지막 값(players.platform)
  app_build  int,
  sessions   int not null default 0,
  play_sec   int not null default 0,
  clears     int not null default 0,
  fails      int not null default 0,
  best_floor int not null default 0,
  ads        int not null default 0,
  floors     jsonb,                         -- {"12": [클리어, 패배]} - floorDays 뒤 floor_weeks로 옮기고 null
  primary key (player_id, day)
);
create index player_days_day_idx on public.player_days (day);

create table public.cohort_days (
  cohort_day date not null,                 -- 설치(players.created_at) KST 날짜
  platform   text not null,
  installs   int not null,
  d1 int, d3 int, d7 int, d14 int, d30 int, -- 그날 접속한 수. 아직 안 지난 칸 = null
  primary key (cohort_day, platform)
);

create table public.floor_weeks (
  week    date not null,                    -- KST 월요일
  floor   int not null,
  clears  int not null default 0,
  fails   int not null default 0,
  players int not null default 0,           -- 플레이어 x 날 수(같은 사람이 이틀 하면 2)
  primary key (week, floor)
);

create table public.daily_kpi (
  day          date not null,
  platform     text not null,
  dau          int not null default 0,
  new          int not null default 0,
  play_sec_avg int,
  sessions_avg numeric(8, 2),
  payers       int not null default 0,
  revenue      int not null default 0,      -- price_krw 합(표시 가격 기준)
  primary key (day, platform)
);

create table public.client_errors (
  hash      text primary key,               -- md5(message + 첫 스택 줄)
  message   text not null,                  -- 300자
  stack     text,                           -- 800자
  platform  text,
  app_build int,                            -- 마지막 값
  first_build int,                          -- 처음 받은 요청의 appBuild(이후 안 바뀜) - 새 빌드에서 처음 나온 오류 표시
  count     int not null default 1,
  players   int not null default 1,         -- 대략(받은 횟수 - 기기가 세션당 한 번만 보냄)
  first_at  timestamptz not null default now(),
  last_at   timestamptz not null default now()
);

create table public.kpi_notes (
  day        date primary key,
  text       text not null,
  updated_at timestamptz default now()
);

alter table public.player_days   enable row level security;
alter table public.cohort_days   enable row level security;
alter table public.floor_weeks   enable row level security;
alter table public.daily_kpi     enable row level security;
alter table public.client_errors enable row level security;
alter table public.kpi_notes     enable row level security;
revoke all on public.player_days, public.cohort_days, public.floor_weeks, public.daily_kpi, public.client_errors, public.kpi_notes
  from anon, authenticated;
grant select, insert, update, delete on public.player_days, public.cohort_days, public.floor_weeks, public.daily_kpi,
  public.client_errors, public.kpi_notes to service_role;

-- 집계 대상: banned·삭제 요청·제외 스위치·계정 병합으로 사라진 계정(players 줄이 아직 남은 경우) 빼고.
create view public.metrics_players with (security_invoker = true) as
  select p.* from public.players p
   where not coalesce(p.banned, false) and p.deleted_at is null and not p.metrics_excluded
     and not exists (select 1 from public.player_merges m where m.from_player = p.id);
revoke all on public.metrics_players from anon, authenticated;
grant select on public.metrics_players to service_role;

-- ---------- 받기 ----------
-- floors 합치기: 층마다 [클리어, 패배] 각각 큰 값(다시 보내도 두 번 안 셈).
create function public.metrics_floors_max(a jsonb, b jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when a is null then b when b is null then a else
    (select jsonb_object_agg(k, jsonb_build_array(
              greatest(coalesce((a -> k ->> 0)::int, 0), coalesce((b -> k ->> 0)::int, 0)),
              greatest(coalesce((a -> k ->> 1)::int, 0), coalesce((b -> k ->> 1)::int, 0))))
       from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) ks)
  end;
$$;

-- p_metrics = _shared/metrics.ts metricsOf가 검사한 묶음(day, sessions, playSec, clears, fails, ads, bestFloor, floors, tutorial, errors).
-- null(SQL null 또는 JSON null) = 묶음 없는 hello(옛 앱): 오늘(KST) 접속만 sessions=1로, 이미 줄이 있으면 그대로.
create function public.metrics_put(p_player uuid, p_build int, p_metrics jsonb)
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
  if p_m is null or jsonb_typeof(p_m) = 'null' then
    insert into public.player_days (player_id, day, platform, app_build, sessions)
    values (p_player, public.save_kst_date(now()), v_platform, p_build, 1)
    on conflict (player_id, day) do nothing;
    return;
  end if;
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

-- ---------- 밤 정리(§4) ----------
-- p_today = KST 오늘(테스트가 날짜를 넘긴다). 어제까지 확정, 어제 묶음은 오늘 안에도 더 올 수 있어 daily_kpi는 이틀을 다시 계산.
create function public.metrics_nightly(p_today date default public.save_kst_date(now()))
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
      select public.save_kst_date(u.purchased_at), case u.store when 'play' then 'android' else u.store end, 0, 0, 0, 0,
             count(distinct u.player_id), coalesce(sum(u.price_krw), 0)
        from public.purchases u
       where u.status in ('verified', 'granted') and u.store <> 'dev'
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

-- ---------- 관리자 ----------
-- 지표 탭(§5). p_platform null = 전체. 카드는 어제 기준(범위와 무관), 코호트·깔때기·그만둔 층은 설치일 p_from~p_to.
create function public.admin_metrics_summary(p_from date, p_to date, p_platform text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with t as (select public.save_kst_date(now()) - 1 as y),
  c as (select cohort_day, sum(installs)::int installs, sum(d1)::int d1, sum(d3)::int d3, sum(d7)::int d7,
               sum(d14)::int d14, sum(d30)::int d30
          from public.cohort_days where p_platform is null or platform = p_platform group by 1),
  k as (select k.* from public.daily_kpi k, t where k.day = t.y and (p_platform is null or k.platform = p_platform)),
  pl as (select p.* from public.metrics_players p
          where public.save_kst_date(p.created_at) between p_from and p_to and (p_platform is null or p.platform = p_platform))
  select jsonb_build_object(
    'ok', true,
    'cards', (select jsonb_build_object(
        'day', t.y,
        'dau', (select coalesce(sum(dau), 0) from k),
        'new', (select coalesce(sum(new), 0) from k),
        'playSecAvg', (select round(sum(play_sec_avg * dau)::numeric / nullif(sum(dau), 0)) from k),
        'd1', (select jsonb_build_object('installs', installs, 'n', d1) from c where cohort_day = t.y - 1),
        'd7', (select jsonb_build_object('installs', installs, 'n', d7) from c where cohort_day = t.y - 7)) from t),
    'cohorts', (select coalesce(jsonb_agg(jsonb_build_object('day', c.cohort_day, 'installs', c.installs, 'd1', c.d1, 'd3', c.d3,
                  'd7', c.d7, 'd14', c.d14, 'd30', c.d30, 'note', n.text) order by c.cohort_day desc), '[]'::jsonb)
                  from c left join public.kpi_notes n on n.day = c.cohort_day where c.cohort_day between p_from and p_to),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'text', text) order by day desc), '[]'::jsonb)
                from public.kpi_notes where day between p_from and p_to),
    'funnel', (select jsonb_build_object(
        'installs', count(*),
        'tutorial', count(tutorial_done_at),
        'tutorialSkipped', count(*) filter (where tutorial_skipped),
        'floors', (select jsonb_object_agg(f, (select count(*) from pl where pl.best_floor >= f))
                     from unnest(array[1, 5, 10, 20, 30, 50, 100]) f)) from pl),
    'quitFloors', (select coalesce(jsonb_agg(jsonb_build_object('floor', best_floor, 'n', n) order by best_floor), '[]'::jsonb)
                     from (select best_floor, count(*) n from pl
                            where best_floor is not null and last_seen_at < now() - interval '7 days' group by 1) q),
    'floorFails', (select coalesce(jsonb_agg(jsonb_build_object('floor', floor, 'clears', cl, 'fails', fa, 'players', pc,
                       'rate', round(fa::numeric / nullif(cl + fa, 0), 3)) order by floor), '[]'::jsonb)
                     from (select floor, sum(clears) cl, sum(fails) fa, sum(players) pc from public.floor_weeks, t
                            where week >= date_trunc('week', t.y::timestamp)::date - 21 group by 1) w),
    'errors', (select coalesce(jsonb_agg(to_jsonb(e) order by e.count desc), '[]'::jsonb)
                 from (select hash, message, stack, platform, app_build, first_build, count, players, first_at, last_at
                         from public.client_errors order by count desc limit 20) e));
$$;

-- 표별 크기(pk·인덱스·toast 포함) + DB 전체(§6).
create function public.admin_metrics_sizes()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('ok', true, 'db', pg_database_size(current_database()),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('table', c.relname, 'bytes', pg_total_relation_size(c.oid))
                 order by pg_total_relation_size(c.oid) desc), '[]'::jsonb)
                 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'));
$$;

-- 홍보 메모(kpi_notes). 빈 글 = 지움. 감사는 admin_player_set과 같은 방식(같은 requestId = 처음 결과).
create function public.admin_kpi_note(p_admin uuid, p_request uuid, p_day date, p_text text, p_reason text, p_ip text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prev jsonb := public.admin_audit_prev(p_request);
  v_before text;
  r jsonb;
begin
  if prev is not null then return prev; end if;
  select text into v_before from public.kpi_notes where day = p_day;
  if coalesce(btrim(p_text), '') = '' then
    delete from public.kpi_notes where day = p_day;
  else
    insert into public.kpi_notes (day, text) values (p_day, p_text)
    on conflict (day) do update set text = excluded.text, updated_at = now();
  end if;
  r := jsonb_build_object('ok', true, 'day', p_day, 'before', v_before, 'after', nullif(btrim(coalesce(p_text, '')), ''));
  insert into public.admin_audit (admin_id, action, target_player, target, request_id, reason, before, after, ip)
  values (p_admin, 'metrics.note.set', null, 'kpi_note:' || p_day, p_request, p_reason, to_jsonb(v_before), r, p_ip);
  return r;
end $$;

-- 플레이어 값 하나: 기존 + metrics_excluded(bool).
create or replace function public.admin_player_set(p_admin uuid, p_request uuid, p_player uuid, p_field text, p_value jsonb,
  p_reason text, p_ip text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prev jsonb := public.admin_audit_prev(p_request);
  pl public.players;
  v_before jsonb;
  v_after jsonb;
  r jsonb;
begin
  if prev is not null then return prev; end if;
  select * into pl from public.players where id = p_player for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'notFound'); end if;
  if p_field = 'note' and jsonb_typeof(p_value) in ('string', 'null') then
    v_before := to_jsonb(pl.note);
    update public.players set note = p_value #>> '{}' where id = p_player;
    v_after := p_value;
  elsif p_field = 'banned' and jsonb_typeof(p_value) = 'boolean' then
    v_before := to_jsonb(pl.banned);
    update public.players set banned = (p_value #>> '{}')::boolean where id = p_player;
    v_after := p_value;
  elsif p_field = 'rank_hidden' and jsonb_typeof(p_value) = 'boolean' then
    v_before := to_jsonb(pl.rank_hidden);
    update public.players set rank_hidden = (p_value #>> '{}')::boolean where id = p_player;
    v_after := p_value;
  elsif p_field = 'metrics_excluded' and jsonb_typeof(p_value) = 'boolean' then
    v_before := to_jsonb(pl.metrics_excluded);
    update public.players set metrics_excluded = (p_value #>> '{}')::boolean where id = p_player;
    v_after := p_value;
  elsif p_field = 'nickname_reset' then
    v_before := to_jsonb(pl.nickname);
    update public.players set nickname = null where id = p_player;
    v_after := 'null'::jsonb;
  else
    return jsonb_build_object('ok', false, 'reason', 'badRequest');
  end if;
  r := jsonb_build_object('ok', true, 'field', p_field, 'before', v_before, 'after', v_after);
  insert into public.admin_audit (admin_id, action, target_player, target, request_id, reason, before, after, ip)
  values (p_admin, 'player.' || p_field, p_player, p_field, p_request, p_reason,
          jsonb_build_object(p_field, v_before), r, p_ip);
  return r;
end $$;

revoke all on function public.metrics_conf(text), public.metrics_floors_max(jsonb, jsonb), public.metrics_put(uuid, int, jsonb),
  public.metrics_nightly(date), public.admin_metrics_summary(date, date, text), public.admin_metrics_sizes(),
  public.admin_kpi_note(uuid, uuid, date, text, text, text) from public, anon, authenticated;

-- 매일 19:10 UTC = 04:10 KST. pg_cron이 없는 곳(테스트용 PGlite)은 건너뛴다.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('metrics-nightly', '10 19 * * *', $c$select public.metrics_nightly()$c$);
  end if;
end $$;
