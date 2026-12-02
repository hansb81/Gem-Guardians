// 겨울 기간 판정(config/seasonal.json winterMenu) - 메뉴 눈과 전투 꾸밈이 같이 쓴다. 기기 시계로 충분(보상 아님).
// 기간 안이면 winterMenu 설정, 밖이거나 꺼짐·실패면 null. 앱 실행 중 한 번만 판정한다.
// shortcut: 켜 둔 채 기간 경계를 넘기면 앱을 다시 켤 때 반영.
let pending = null;
export function loadWinter() {
  pending ??= fetch('config/seasonal.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((c) => {
      const w = c?.winterMenu;
      const now = Date.now();
      return w?.enabled && now >= Date.parse(w.from) && now <= Date.parse(w.to) ? w : null;
    });
  return pending;
}
