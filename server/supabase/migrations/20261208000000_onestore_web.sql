-- 원스토어 웹게임(docs/onestore-web.md §6): players.onestore_player_id(SDK playerId, 게임별 가명 ID)로 계정을 잇는다.
-- iframe 안 localStorage는 지워질 수 있다 -> 로컬 데이터가 없어져 새 익명 계정 N으로 들어와도, 같은 playerId의 옛 계정 O 기록을
-- 토스 재설치 복구(20261128000000_toss_restore.sql)와 같은 방식으로 N에 옮긴다. N의 기기 save가 비어 있으면
-- 클라이언트(CloudSave.syncOnStart fresh)가 충돌 화면 없이 서버 save를 받는다.
-- 주의(§6 v1 수용): playerId는 기기가 보낸 값 그대로다(원스토어에 서명된 플레이어 정보 API가 없음). 남의 playerId를 알면 진행을
-- 가져갈 수 있다 - 게임별 가명 ID라 추측은 어렵다. 결제는 서버 검증된 구매의 developerPayload와 따로 대조한다(B단계).

alter table public.players add column onestore_player_id text unique;
insert into public.app_versions (platform) values ('onestore-web') on conflict do nothing;

-- 삭제 표시된 계정(me_delete·복구로 옮겨진 O)은 playerId를 놓는다 - 개인정보 정리 + 같은 사용자가 새 계정에 다시 쓸 수 있게(unique).
create function public.players_release_onestore()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.onestore_player_id := null;
  return new;
end $$;
create trigger players_release_onestore before update on public.players
  for each row when (new.deleted_at is not null and new.onestore_player_id is not null)
  execute function public.players_release_onestore();

-- O의 기록 전부 -> N(본문은 toss_restore에서 그대로 옮김). keep = player_merges.keep('toss' | 'onestore-web').
create function public.player_move(p_from uuid, p_to uuid, p_keep text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  o public.players;
begin
  select * into o from public.players where id = p_from;
  -- N의 시작 기록(hello 직후라 거의 없음)은 버리고 O 것으로.
  delete from public.claims where player_id = p_to;
  delete from public.attendance where player_id = p_to;
  delete from public.normal_best where player_id = p_to;
  delete from public.comp_runs where player_id = p_to;
  delete from public.comp_best where player_id = p_to;
  delete from public.season_results where player_id = p_to;
  delete from public.mail where player_id = p_to;
  delete from public.save_backups where player_id = p_to;
  delete from public.rate_calls where player_id = p_to;
  delete from public.coupon_tries where player_id = p_to;
  delete from public.ad_nonces where player_id = p_to;
  delete from public.merge_tickets where from_player = p_to;

  update public.claims set player_id = p_to where player_id = o.id;
  update public.attendance set player_id = p_to where player_id = o.id;
  update public.normal_best set player_id = p_to where player_id = o.id;
  update public.comp_runs set player_id = p_to where player_id = o.id;
  update public.comp_best set player_id = p_to where player_id = o.id;
  update public.season_results set player_id = p_to where player_id = o.id;
  update public.mail set player_id = p_to where player_id = o.id;
  update public.saves set player_id = p_to where player_id = o.id;
  update public.save_backups set player_id = p_to where player_id = o.id;
  update public.rate_calls set player_id = p_to where player_id = o.id;
  update public.coupon_tries set player_id = p_to where player_id = o.id;
  update public.purchases set player_id = p_to where player_id = o.id;
  update public.ad_views set player_id = p_to where player_id = o.id;
  delete from public.ad_nonces where player_id = o.id;
  delete from public.merge_tickets where from_player = o.id;
  update public.admin_grants set player_ids = array_replace(player_ids, o.id, p_to) where o.id = any(player_ids);

  -- 플레이어 줄: 닉네임(unique)은 O에서 먼저 비우고 N으로. 밴·숨김·메모도 따라간다.
  update public.players set nickname = null, legacy_id = null, toss_key_hash = null, deleted_at = now() where id = o.id;
  update public.players set nickname = o.nickname, statue = o.statue, created_at = o.created_at, banned = o.banned,
         note = o.note, rank_hidden = o.rank_hidden, legacy_id = coalesce(legacy_id, o.legacy_id)
   where id = p_to;
  -- 웹훅·문의에서 옛 id -> 지금 id(player_resolve).
  update public.player_merges set to_player = p_to where to_player = o.id;
  insert into public.player_merges (from_player, to_player, keep) values (o.id, p_to, p_keep)
  on conflict (from_player) do update set to_player = excluded.to_player, keep = excluded.keep, at = now();
end $$;
revoke all on function public.player_move(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.player_move(uuid, uuid, text) to service_role;

-- 토스 복구도 같은 이동 함수로(동작 같음).
create or replace function public.toss_restore(p_to uuid, p_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  o public.players;
begin
  if p_hash is null or p_hash = '' then return jsonb_build_object('ok', false, 'reason', 'noKey'); end if;
  if exists (select 1 from public.saves where player_id = p_to)
     or exists (select 1 from public.purchases where player_id = p_to) then
    return jsonb_build_object('ok', false, 'reason', 'notFresh');
  end if;
  select p.* into o from public.players p join public.saves s on s.player_id = p.id
   where p.toss_key_hash = p_hash and p.id <> p_to and p.deleted_at is null and coalesce(cardinality(p.linked), 0) = 0
   order by s.updated_at desc limit 1
   for update of p;
  if not found then return jsonb_build_object('ok', false, 'reason', 'none'); end if;
  perform public.player_move(o.id, p_to, 'toss');
  return jsonb_build_object('ok', true, 'from', o.id);
end $$;

-- hello(onestore-web)마다: playerId를 이 계정 N에 연결. 다른 계정 O가 갖고 있으면
--   N이 새 계정(save·결제 없음) -> O 기록을 N으로 옮기고 연결도 N으로(ok, from)
--   N에 이미 진행이 있음 -> 둘 다 진행이 있어 고를 수 없다 - 연결은 O에 두고 notFresh(문의 때 player_merges 없이 관리자 처리)
-- Google 연결 계정도 옮긴다(원스토어 웹은 Google 로그인이 없다 - O에 연결이 있다면 다른 빌드에서 만든 것이 아니라 같은 사용자).
create function public.onestore_restore(p_to uuid, p_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  o public.players;
begin
  if p_id is null or p_id = '' or length(p_id) > 128 then return jsonb_build_object('ok', false, 'reason', 'noKey'); end if;
  select * into o from public.players where onestore_player_id = p_id and id <> p_to for update;
  if not found then
    update public.players set onestore_player_id = p_id where id = p_to and onestore_player_id is distinct from p_id;
    return jsonb_build_object('ok', false, 'reason', 'none');
  end if;
  if exists (select 1 from public.saves where player_id = p_to)
     or exists (select 1 from public.purchases where player_id = p_to) then
    return jsonb_build_object('ok', false, 'reason', 'notFresh');
  end if;
  perform public.player_move(o.id, p_to, 'onestore-web'); -- O deleted_at -> 트리거가 O의 playerId를 비운다
  update public.players set onestore_player_id = p_id where id = p_to;
  return jsonb_build_object('ok', true, 'from', o.id);
end $$;
revoke all on function public.onestore_restore(uuid, text) from public, anon, authenticated;
grant execute on function public.onestore_restore(uuid, text) to service_role;
