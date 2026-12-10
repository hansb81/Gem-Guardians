-- 환생 원격 끄기(docs/rebirth.md 11-3): hello가 flags.rebirthOff로 내려준다. 끄기만 - 앱 config가 꺼져 있으면 이 값과 상관없이 꺼짐.
-- minBuild와 같은 표(마켓별 한 줄). 관리자 토글은 없음 - SQL로 바꾼다.
alter table public.app_versions add column rebirth_off boolean not null default false;
