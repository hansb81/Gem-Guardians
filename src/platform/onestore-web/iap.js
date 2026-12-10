// 결제 provider: 원스토어 웹 SDK(docs/onestore-web.md §5). 기기에는 소비/복원 API가 없다 - 확인·consume/acknowledge·미지급 복구는
// 서버(iap-verify onestore_web, iap-recover, onestore-pns, 크론)가 한다. 흐름:
//   purchase -> sdk.iap.purchase -> onGrant(productKey, purchaseToken) -> (src/shop/iap.js withVerify) iap-verify가 확인·기록·소비
//   -> 지급(txId iap:{key}:{token}). 결제 직후 앱이 꺼진 것 = 서버 기록(verified) 또는 원스토어 미확인 목록에 남는다.
//   웹 SDK에는 구매 조회 API가 없어 서버 iap-recover가 원스토어 서버 API(미확인 목록·구매 조회)로 대신 찾는다(scan):
//   recoverPending(시작 = hello 뒤, 상점 진입) = scan(서버가 분당 1번으로 제한), restore·recoverNow(버튼) = 강제 scan,
//   복귀 = DB 목록만(앞에서 서버에 못 닿았으면 scan). 서버 로그인 전에는 부를 수 없다(needsServer - src/shop/iap.js가 hello를 기다림).
// developerPayload = `${productKey}|${서버 플레이어 id 앞 8자}|${intentId}` - 200byte 제한. 서버가 주인을 이 앞 8자로 찾는다.
import products from '../../../config/products.json' with { type: 'json' };

const CHUNK = 20; // getProductDetailsAsync 한 번 최대
// SDK reason -> 상점이 아는 reason(src/render/shopScreen.js 토스트).
const REASON = {
  user_cancelled: 'userCancelled', // 조용히
  need_login: 'needLogin',
  need_update: 'needUpdate',
  already_processing: 'busy',
  timeout: 'busy',
  rate_limited: 'busy',
};

// sdk = 원스토어 Web SDK 인스턴스, call = 서버 호출(src/net/api.js call), catalog는 tests에서 바꿔 끼운다.
export default function onestoreWebIap({ sdk, platform, call, catalog = products }) {
  const storeIdOf = (key) => catalog[key]?.ids?.onestoreWeb ?? null;
  const keyOfStoreId = (id) => Object.keys(catalog).find((k) => !k.startsWith('_') && storeIdOf(k) === id) ?? null;
  let payloadPlayer = '';
  let busy = false; // 결제 창이 떠 있는 동안 복귀 훑기를 막는다
  let lastOnGrant = null; // 게임이 recoverPending으로 넘긴 onGrant - 복귀 때 다시 쓴다

  let reached = false; // 서버 iap-recover에 한 번이라도 닿았는지 - 못 닿았으면(로그인 전·오프라인) 복귀 때 scan으로 다시

  // 서버 목록 -> 기기 지급(onGrant = withVerify로 감싼 것 - iap-verify는 이미 확인된 주문이면 원스토어를 다시 안 부른다).
  async function recover(onGrant, scan, force = false) {
    if (!platform.caps.iap) return [];
    const r = await call('iap-recover', { scan, force });
    if (!r?.ok) return [];
    reached = true;
    const out = [];
    for (const { productKey, orderId } of r.purchases ?? []) {
      if (!catalog[productKey]) continue;
      out.push({ ok: !!(await onGrant(productKey, orderId)), productKey, orderId });
    }
    return out;
  }

  const iap = {
    logIn(playerId) {
      payloadPlayer = String(playerId ?? '').slice(0, 8);
    },
    // [{ key, storeId, priceText, priceKRW }] - 지원 안 하거나 실패하면 [](상점은 config 가격 그대로).
    async getProducts() {
      if (!platform.caps.iap || !sdk.iap?.isSupported?.('getProductDetails')) return [];
      const ids = Object.keys(catalog).filter((k) => !k.startsWith('_')).map(storeIdOf).filter(Boolean);
      const out = [];
      for (let i = 0; i < ids.length; i += CHUNK) {
        const list = await sdk.iap.getProductDetailsAsync(ids.slice(i, i + CHUNK)).catch(() => []);
        for (const p of list) {
          const key = keyOfStoreId(p.productId);
          if (key) out.push({ key, storeId: p.productId, priceText: p.price, priceKRW: catalog[key].priceKRW });
        }
      }
      return out;
    },

    async purchase(productKey, onGrant) {
      const productId = storeIdOf(productKey);
      if (!platform.caps.iap || !productId) return { ok: false, productKey, reason: 'noSku' };
      // 서버 로그인 전(payload 주인 칸이 빔)이면 결제를 시작하지 않는다 - 서버가 주인을 못 찾아 3일 뒤 자동 취소되면
      // "돈은 나갔는데 아이템이 안 오고 며칠 뒤 환불"이 된다. logIn은 hello 뒤 syncServerIap가 부른다.
      if (!payloadPlayer) return { ok: false, productKey, reason: 'notReady' };
      const developerPayload = `${productKey}|${payloadPlayer}|${Date.now().toString(36)}`;
      busy = true;
      let res;
      try {
        res = await sdk.iap.purchase({ productId, developerPayload });
      } catch (e) {
        const reason = e?.reason ?? 'internal_error';
        // 이미 보유 = 예전 결제가 소비 전(앱이 꺼져 서버 확인까지 못 감) -> 서버가 미확인 목록에서 찾아 마무리, 그 결과로 지급.
        if (reason === 'already_owned') {
          const got = await recover(onGrant, true, true).catch(() => []);
          return { ok: false, productKey, reason: 'alreadyOwned', recovered: got.filter((g) => g.ok).length };
        }
        return { ok: false, productKey, reason: REASON[reason] ?? 'failed' };
      } finally {
        busy = false;
      }
      // 결과의 productId는 SDK가 앱 응답 customProdId에서 채운다(우리가 보낸 partnerInAppId와 모양이 다를 수 있다) - 비교하지 않는다.
      // 상품이 맞는지는 서버가 원스토어에 (우리 상품 ID, 토큰)으로 조회해 확인한다(다르면 404 = invalid).
      const orderId = typeof res?.purchaseToken === 'string' ? res.purchaseToken : ''; // 안드로이드 원스토어와 같게 토큰이 주문 번호
      if (!orderId) {
        // 앱 응답에 토큰이 없음 - 빈 주문 번호로 지급하지 않고 서버(PNS·미확인 목록)에서 이 결제를 찾아 지급한다.
        console.warn('[onestore-web] purchase result without purchaseToken', Object.keys(res ?? {}));
        const mine = (await recover(onGrant, true, true).catch(() => [])).find((g) => g.ok && g.productKey === productKey);
        return mine ? { ok: true, productKey, orderId: mine.orderId } : { ok: false, productKey, reason: 'verifying' };
      }
      return { ok: !!(await onGrant(productKey, orderId)), productKey, orderId };
    },

    needsServer: true, // 복구가 서버 호출 - 시작 때 hello(로그인) 뒤에 부른다(src/shop/iap.js startPendingPurchases)
    shopRecover: true, // 상점 진입 때도 복구(src/shop/iap.js recoverOnShop)
    recoverPending: (onGrant) => recover((lastOnGrant = onGrant), true),
    restore: (onGrant) => recover(onGrant, true, true),
    recoverNow: (onGrant) => recover(onGrant, true, true), // 상점 "아이템이 안 들어왔어요" 버튼
    getStoreStatus: () => null,
  };

  return {
    iap,
    // 복귀 때도 서버 목록 한 번(결제 창 때문에 생긴 pause/resume은 건너뜀).
    onResume() {
      if (lastOnGrant && !busy) recover(lastOnGrant, !reached).catch(() => {});
    },
  };
}
