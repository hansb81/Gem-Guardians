-- 최소 버전 체크(docs/app-update.md §4-1). 마켓별 최소·최신 빌드 - hello가 읽고(service_role), 관리자 action version.*가 쓴다.
-- 클라이언트 직접 접근 없음(다른 운영 표와 같이 RLS 켜고 anon·authenticated 권한 없음).
create table public.app_versions (
  platform       text primary key,                 -- players.platform 값(hello PLATFORMS)
  min_build      int not null default 0,           -- 이보다 낮으면 force
  latest_build   int not null default 0,           -- 이보다 낮으면 recommend
  latest_version text,                             -- 표시용 "1.0.7"
  updated_at     timestamptz default now(),
  updated_by     uuid,                             -- 관리자 uid
  constraint app_versions_builds check (min_build between 0 and 1000000 and latest_build between 0 and 1000000
                                        and min_build <= latest_build)
);
insert into public.app_versions (platform) values ('android'), ('onestore'), ('web'), ('toss'), ('ios');

alter table public.players add column app_build int;  -- hello가 저장(appBuild 없는 옛 앱 = 0)

alter table public.app_versions enable row level security;
revoke all on public.app_versions from anon, authenticated;

-- 관리자 버전 탭: 최근 7일 접속자(삭제 계정 제외)의 마켓별 빌드 분포. 이 기능 전에 마지막으로 본 사람은 app_build null -> 0.
create function public.admin_version_dist()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'build', build, 'n', n) order by platform, build desc), '[]'::jsonb)
    from (select p.platform, coalesce(p.app_build, 0) as build, count(*)::int as n
            from public.players p
           where p.last_seen_at > now() - interval '7 days' and p.deleted_at is null and p.platform is not null
           group by 1, 2) d;
$$;
revoke all on function public.admin_version_dist() from public, anon, authenticated;
