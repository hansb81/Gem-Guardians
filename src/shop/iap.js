// 현금 결제 입구(호출부 src/render/shopScreen.js, main.js): 어댑터(platform.iap)는 게임이 넘긴 onGrant(productKey, orderId)만
// 부르고, 게임은 inventory txId `iap:{productKey}:{orderId}` 한 번으로 지급한다(src/platform/interface.js).
// 실제 결제는 마켓 어댑터, 개발용 가짜 결제는 src/platform/dev(?dev=1).
// 서버가 켜져 있으면(docs/server.md §7) onGrant 앞에 서버 확인: iap-verify -> ok면 지급 -> iap-granted.
// 서버 실패·오프라인이면 iapStrict=false: 지급 + pendingVerify에 남김 / true: 지급 안 함 + pendingVerify. 다음 hello 뒤 다시 확인.
import { platform, PLATFORM_ID } from '../platform/index.js';
import { net, feature } from '../net/api.js';
import { IapService } from '../net/services.js';
import { storage } from '../platform/storage.js';

const fail = (productKey) => (e) => ({ ok: false, productKey, reason: String(e?.message ?? e) });

// 서버 purchases.store 이름. 개발 패널 가짜 결제 = 'dev'(서버 DEV_IAP=true일 때만 verified).
const STORE = { android: 'play', ios: 'ios', onestore: 'onestore', toss: 'toss', 'onestore-web': 'onestore_web' };
const storeName = () => (platform.dev ? 'dev' : STORE[PLATFORM_ID] ?? null); // dev 먼저 - 원스토어 웹 vite dev 가짜 결제도 'dev'
// 다시 물어볼 실패(연결·반영 지연·서버 오류). owner·refunded·notImplemented 같은 판정은 다시 묻지 않는다.
const RETRY = new Set(['offline', 'notFound', 'rateLimited', 'error', 'auth']);
const retryable = (reason) => RETRY.has(reason) || /^http5/.test(reason ?? '');
// 서버가 확정으로 거절 - iapStrict와 상관없이 지급하지 않는다. invalid는 일시 판정일 수 있어(원스토어 환경 착오 등,
// server iap_record) pendingVerify에 남겨 다음 시작 때 다시 묻는다. owner·refunded는 다시 묻지 않는다.
// mailed = 원스토어 웹에서 기기가 30분 넘게 안 받아 가 서버가 우편으로 보냄(우편함에서 받는다).
const DENY = new Set(['owner', 'refunded', 'invalid', 'mailed']);
const recheck = (reason) => retryable(reason) || reason === 'invalid';

// [{ store, productKey, orderId, bundle, granted }] - granted = 이 기기에서 이미 지급함(iapStrict false). 그런 항목은 재확인 때
// 서버 기록만 하고 다시 주지 않는다: 계정 삭제·계정 전환으로 save가 바뀌면 grantedTx가 비어 txId 중복 방지가 안 걸린다(docs/auth.md §14).
const PV = 'pendingVerify';
// 예전 항목(granted 없음)은 bundle(지급 delta)이 있으면 지급 끝난 것.
const alreadyGranted = (p) => p.granted ?? p.bundle != null;
const pendings = () => storage.load(PV) ?? [];
const same = (a, b) => a.store === b.store && a.orderId === b.orderId;
function savePendings(list) {
  storage.save(PV, list);
  return storage.flush(); // 결제 기록이라 디바운스 기다리지 않고 바로
}

// onGrant 앞에 서버 확인을 끼운다. state.verifying = iapStrict로 지급을 미뤘음(상점이 안내 문구를 띄운다).
export function withVerify(onGrant, state = {}) {
  return async (productKey, orderId) => {
    const store = storeName();
    if (!net.enabled || !store) return onGrant(productKey, orderId); // 서버 없음 = 지금 동작
    const v = await IapService.verify(store, productKey, orderId);
    if (v.ok) {
      const got = await onGrant(productKey, orderId);
      if (got) IapService.granted(v.txId, got.delta ?? null);
      return got;
    }
    // v1(iapStrict=false): 손님이 돈 내고 못 받는 게 최악 - 지급하고 기록만(§7). 준 bundle은 재확인 때 서버로.
    // 확정 거절(owner·refunded·invalid)은 strict가 아니어도 지급하지 않는다.
    const hold = feature('iapStrict') || DENY.has(v.reason);
    const got = hold ? false : await onGrant(productKey, orderId);
    const entry = { store, productKey, orderId, bundle: got?.delta ?? null, granted: !!got };
    const again = recheck(v.reason);
    if (again && !pendings().some((p) => same(p, entry))) await savePendings([...pendings(), entry]);
    if (hold && again) state.verifying = true;
    return got;
  };
}

export function purchase(productKey, onGrant) {
  const state = {};
  return platform.iap
    .purchase(productKey, withVerify(onGrant, state))
    .then((r) => (!r?.ok && state.verifying ? { ...r, reason: 'verifying' } : r))
    .catch(fail(productKey));
}

// 시작 시 미지급 주문 복구.
export function recoverPending(onGrant) {
  return platform.iap.recoverPending(withVerify(onGrant)).catch(() => []);
}

// 복구 안내용: onGrant를 감싸 이번에 새로 지급한 주문의 delta만 모은다(이미 받은 주문은 지급 함수가 delta null).
export function collectGrants(onGrant) {
  const deltas = [];
  return {
    deltas,
    onGrant: async (productKey, orderId) => {
      const got = await onGrant(productKey, orderId);
      if (got?.delta) deltas.push(got.delta);
      return got;
    },
  };
}

// 상점 진입 때 미지급 복구(원스토어·원스토어 웹 - 원스토어 검증 요구). 60초에 한 번.
const SHOP_RECOVER_MS = 60 * 1000;
let shopRecoverAt = -Infinity;
export function recoverOnShop(onGrant, now = Date.now()) {
  if (!platform.caps.iap || !platform.iap.shopRecover || now - shopRecoverAt < SHOP_RECOVER_MS) return Promise.resolve([]);
  shopRecoverAt = now;
  return recoverPending(onGrant);
}

// 상점 "아이템이 안 들어왔어요" 버튼 - 한도 없이 바로(원스토어 웹은 서버가 원스토어에 강제 조회).
export function recoverNow(onGrant) {
  const go = platform.iap.recoverNow ?? platform.iap.recoverPending;
  return go(withVerify(onGrant)).catch(() => []);
}

// 구매 내역 복원(비소모성 다시 지급 + 환불 회수).
export function restore(onGrant, onRevoke) {
  return platform.iap.restore(withVerify(onGrant), onRevoke).catch(() => []);
}

// 남은 결제 대기열 수 = pendingVerify(서버 확인 못 함) + 플랫폼 pendingPurchases(결제 직전 기록, play.js).
export async function pendingCount() {
  return pendings().length + ((await platform.iap.pendingCount?.().catch(() => 0)) ?? 0);
}

// 결제 대기열 비우기(docs/auth.md §5-4): 미지급 주문 복구(서버 확인 끼움) -> 서버 재확인. 계정이 바뀌기 전과 시작 때.
// -> { ok: 남은 게 0, left }
export async function flushPendingPurchases({ onGrant, onRevoke, onReclaim, grantedTx }) {
  if (platform.caps.iap) await recoverPending(onGrant);
  await syncServerIap({ onGrant, onRevoke, onReclaim, grantedTx });
  const left = await pendingCount();
  return { ok: left === 0, left };
}

// 시작 때: 미지급 주문 복구(기기 지급)는 hello를 기다리지 않고 바로, 서버 확인(syncServerIap)만 hello 뒤.
// 서버가 꺼졌거나 느려도(로그인·hello는 타임아웃이 없거나 8초x2) 결제한 손님이 바로 받는다.
// withVerify는 서버 확인을 못 하면(iapStrict false) 지급하고 pendingVerify에 남긴다 -> hello 뒤 syncServerIap가 다시 확인.
// 단 복구 자체가 서버 호출인 마켓(원스토어 웹 needsServer)은 로그인 전에 부르면 서버에 닿지 못하고 빈 목록으로 끝난다
// (2026-12-10 원스토어 검증 실패 원인) - 그 마켓만 hello(ready) 뒤에.
export function startPendingPurchases(env, ready, { autoRestore = false } = {}) {
  const start = platform.iap.needsServer ? Promise.resolve(ready) : Promise.resolve();
  const recovered = (platform.caps.iap ? start.then(() => recoverPending(env.onGrant)) : Promise.resolve([])).then((r) => {
    // 토스: 복원 버튼이 없고 앱을 지우면 Storage도 지워진다 - 시작할 때 완료 주문으로 비소모성을 되살린다(txId라 중복 없음).
    if (autoRestore) return restore(env.onGrant, env.onRevoke).then(() => r);
    return r;
  });
  const synced = Promise.resolve(ready).then(() => syncServerIap(env));
  return { recovered, synced };
}

// hello 뒤 한 번: RevenueCat logIn(서버 플레이어 id) -> 환불 회수 -> pendingVerify 다시 확인.
// onGrant는 감싸지 않은 지급 함수(txId라 이미 받은 주문은 duplicate로 ok).
export async function syncServerIap({ onGrant, onRevoke, onReclaim, grantedTx }) {
  if (net.playerId) await platform.iap.logIn?.(net.playerId);
  if (!net.on) return;
  // 광고 제거 회수 - 이 기기가 그 주문(iap:{키}:{주문})으로 받은 경우만(shop.js revokePaidProduct가 adFree만 뺀다).
  if (net.hello?.revoke?.includes('adFree')) {
    for (const { productKey, orderId } of net.hello.revokeOrders ?? []) {
      if (grantedTx().includes(`iap:${productKey}:${orderId}`)) onRevoke(productKey, orderId);
    }
  }
  // 다이아·아이템·4번째 슬롯·패스 회수. 서버는 회수한 뒤에도 90일 동안 계속 내려준다(클라우드 저장이 회수 전으로 되돌아가도 다시 맞게) -
  // 한 번만은 save의 reclaim:iap:… txId가 지킨다.
  for (const r of net.hello?.refunds ?? []) {
    const delta = onReclaim?.(r);
    if (delta) IapService.reclaimed(`iap:${r.productKey}:${r.orderId}`, delta);
  }
  for (const p of pendings()) {
    const v = await IapService.verify(p.store, p.productKey, p.orderId, { retryMs: 0 });
    if (recheck(v.reason)) continue;
    if (v.ok) {
      if (alreadyGranted(p)) {
        IapService.granted(v.txId, p.bundle ?? null); // 이 기기에서 이미 줌 - 서버 기록만(지금 save가 다른 계정 것이어도 다시 안 줌)
      } else {
        const got = await onGrant(p.productKey, p.orderId);
        if (!got) continue;
        IapService.granted(v.txId, got.delta ?? p.bundle ?? null); // 이미 지급(duplicate)이면 그때 남긴 bundle
      }
    }
    await savePendings(pendings().filter((x) => !same(x, p)));
  }
}
