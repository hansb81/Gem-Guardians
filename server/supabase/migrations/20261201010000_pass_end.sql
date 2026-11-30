-- 패스 해지(일부 환불, docs/server.md §7-1): 관리자가 켜면 환불 상태와 상관없이 기기가 그 패스만 끝낸다.
alter table public.purchases add column pass_end boolean not null default false;
