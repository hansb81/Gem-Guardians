-- 알림 수신 동의 기록(docs/notifications.md §5): 앱이 hello에 push {info, ad, adAt}를 실어 보내면 바뀌었을 때만 갱신한다.
-- push_ad_at = 기기에서 광고성 수신에 동의한 시각(철회하면 null), push_updated_at = 서버가 마지막으로 값을 바꾼 시각(분쟁 시 증빙).
-- 옛 앱(push 없음)은 null 그대로. v2 FCM 원격 푸시가 push_ad·push_info를 그대로 쓴다.
alter table public.players
  add column push_info boolean,
  add column push_ad boolean,
  add column push_ad_at timestamptz,
  add column push_updated_at timestamptz;
