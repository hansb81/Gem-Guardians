-- 계정 삭제 때 남은 플레이어 ID 지우기(개인정보 처리방침 3번 "결제 기록은 플레이어와의 연결을 끊고 이름 없이 보관").
-- 예전 me_delete는 purchases.player_id만 null로 했고, 결제 원본(purchases.raw - RevenueCat 이벤트의 app_user_id 등)과
-- server_log.body에는 ID가 그대로 남았다. 이제 두 곳의 ID 문자열을 'deleted'로 바꾼다. 주문번호·상품·금액·상태는 그대로.
-- 본문은 20261114000000_account.sql의 me_delete + 마지막 두 update.
create or replace function public.me_delete(p_player uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  pid text := p_player::text;
begin
  delete from public.claims where player_id = p_player;
  delete from public.attendance where player_id = p_player;
  delete from public.normal_best where player_id = p_player;
  delete from public.mail where player_id = p_player;
  delete from public.rate_calls where player_id = p_player;
  delete from public.comp_runs where player_id = p_player;
  delete from public.comp_best where player_id = p_player;
  delete from public.season_results where player_id = p_player;
  delete from public.ad_nonces where player_id = p_player;
  delete from public.coupon_tries where player_id = p_player;
  delete from public.saves where player_id = p_player;
  delete from public.save_backups where player_id = p_player;
  delete from public.merge_tickets where from_player = p_player;
  update public.ad_views set player_id = null where player_id = p_player;
  -- 결제 원본: 이 플레이어의 결제 줄만(player_id로 찾음 - raw 전체를 훑지 않는다).
  update public.purchases set player_id = null, raw = replace(raw::text, pid, 'deleted')::jsonb
   where player_id = p_player;
  -- shortcut: server_log는 본문 문자열 검색(색인 없음) - 로그가 수십만 줄을 넘어 삭제가 느려지면 player_id 열 + 색인으로.
  update public.server_log set body = replace(body::text, pid, 'deleted')::jsonb
   where body::text like '%' || pid || '%';
  update public.players set nickname = null, legacy_id = null, toss_key_hash = null, deleted_at = now()
   where id = p_player;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.me_delete(uuid) from public, anon, authenticated;
grant execute on function public.me_delete(uuid) to service_role;
