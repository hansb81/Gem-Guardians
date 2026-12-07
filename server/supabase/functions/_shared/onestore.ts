// 원스토어 서버 API V7 공용(docs/server.md §7-2, docs/onestore-web.md §5). 앱 두 개가 같은 API를 clientId만 바꿔 쓴다:
//   android = 안드로이드 원스토어판(PID 0001013833). 기기(SDK V21)가 consume/acknowledge - 서버는 조회·환불 목록만.
//   web     = 원스토어 웹게임. 기기에 소비 API가 없어 서버가 consume/acknowledge(3일 안에 안 하면 자동 취소).
// Secrets: ONESTORE_CLIENT_ID/SECRET(android), ONESTORE_WEB_CLIENT_ID/SECRET(web).
// 운영만 받기(테스트 결제 거절) 스위치는 앱마다: ONESTORE_ENV(android), ONESTORE_WEB_ENV(web) = prod면 운영만, 그 밖·없음 = 테스트 결제도.
// 연결·인증 실패는 던진다 -> iap-verify가 'error'로 답하고 기기는 pendingVerify로 다시 묻는다.
export type StoreResult = { status: string; raw?: unknown };
export type OneApp = "android" | "web";

const ONE_HOST: Record<string, string> = { test: "https://sbpp.onestore.net", prod: "https://iap-apis.onestore.net" };
const ONE_MARKET = { "x-market-code": "MKT_ONE" };
const SECRET: Record<OneApp, [string, string]> = {
  android: ["ONESTORE_CLIENT_ID", "ONESTORE_CLIENT_SECRET"],
  web: ["ONESTORE_WEB_CLIENT_ID", "ONESTORE_WEB_CLIENT_SECRET"],
};
const oneTokens: Record<string, { token: string; exp: number }> = {}; // 앱x환경별(테스트/운영 토큰은 따로 발급)

export const prodOnly = (app: OneApp = "android") => Deno.env.get(app === "web" ? "ONESTORE_WEB_ENV" : "ONESTORE_ENV") === "prod";
// 안드로이드: 테스트(샌드박스) 결제의 purchaseToken은 SANDBOX로 시작한다(2026-12-01 테스트 주문 5건 확인).
export const oneEnvOf = (purchaseToken: string, prodOnly: boolean) => !prodOnly && purchaseToken.startsWith("SANDBOX") ? "test" : "prod";
// 조회할 환경 순서. 웹은 토큰 모양으로 환경을 알 수 있는지 확인 전이라 운영 -> (테스트 허용이면) 검증 서버 순으로 묻는다.
export const oneEnvs = (app: OneApp, purchaseToken = "") =>
  app === "android" ? [oneEnvOf(purchaseToken, prodOnly())] : prodOnly("web") ? ["prod"] : ["prod", "test"];

export function oneClientId(app: OneApp) {
  return Deno.env.get(SECRET[app][0]) ?? null;
}
function oneEnv(app: OneApp, env: string) {
  const clientId = Deno.env.get(SECRET[app][0]);
  const secret = Deno.env.get(SECRET[app][1]);
  if (!clientId || !secret) throw new Error(`onestore ${app} secrets missing`);
  return { app, env, host: ONE_HOST[env], clientId, secret, key: `${app}:${env}` };
}

// 토큰 1시간짜리. 10분 넘게 남았으면 재사용(원스토어 안내: 600초 미만이면 새로 발급).
async function oneToken(e: ReturnType<typeof oneEnv>) {
  const c = oneTokens[e.key];
  if (c && c.exp - Date.now() > 600e3) return c.token;
  const res = await fetch(`${e.host}/v7/oauth/token`, {
    method: "POST",
    headers: { ...ONE_MARKET, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: e.clientId, client_secret: e.secret }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`onestore token ${res.status}`);
  const j = await res.json();
  oneTokens[e.key] = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return j.access_token as string;
}

async function oneCall(app: OneApp, env: string, path: string, method = "GET", body?: unknown) {
  const e = oneEnv(app, env);
  const res = await fetch(`${e.host}/v7/apps/${encodeURIComponent(e.clientId)}${path}`, {
    method,
    headers: { ...ONE_MARKET, "Content-Type": "application/json", Authorization: `Bearer ${await oneToken(e)}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401) delete oneTokens[e.key]; // 만료·폐기 -> 다음 호출 때 새로
  return { status: res.status, body: await res.json().catch(() => null) };
}

// developerPayload = `${productKey}|${플레이어 id 앞 8자}`(+ 웹은 `|${intentId}`) - 원스토어 제한 200byte.
// 서버 로그인 전에 산 것은 `${productKey}|`(플레이어 칸 빔) - 상품만 맞으면 통과.
export function onestorePayloadOk(payload: unknown, productKey: string, uid: string) {
  if (typeof payload !== "string") return false;
  const [key, who = ""] = payload.split("|");
  return key === productKey && (who === "" || who === uid.slice(0, 8));
}
// payload의 플레이어 칸(앞 8자) - PNS·크론이 주인을 찾는다. 없으면 "".
export const payloadPlayer = (payload: unknown) => (typeof payload === "string" ? payload.split("|")[1] ?? "" : "");

const purchasePath = (productId: string, token: string, kind = "inapp") =>
  `/purchases/${kind}/products/${encodeURIComponent(productId)}/${encodeURIComponent(token)}`;

// GET .../purchases/inapp/products/{productId}/{purchaseToken}: purchaseState 0 = 구매완료, 1 = 취소(환불).
// 404 NoSuchData = 없는 토큰(또는 테스트/운영 환경 착오) -> invalid. 응답에 환경 칸이 없어 답한 쪽을 raw._env로 남긴다.
export async function verifyOneStore(productId: string, purchaseToken: string, app: OneApp = "android"): Promise<StoreResult> {
  let last: unknown = null;
  for (const env of oneEnvs(app, purchaseToken)) {
    const r = await oneCall(app, env, purchasePath(productId, purchaseToken));
    if (r.status === 404 || (r.status === 400 && r.body?.error?.code === "NoSuchData")) {
      last = r.body;
      continue;
    }
    if (r.status !== 200 || !r.body) throw new Error(`onestore purchase ${r.status} ${JSON.stringify(r.body)}`);
    const raw = app === "web" ? { ...r.body, _env: env } : r.body;
    return { status: r.body.purchaseState === 0 ? "verified" : r.body.purchaseState === 1 ? "refunded" : "invalid", raw };
  }
  return { status: "invalid", raw: last };
}

// 웹: 지급 확인 뒤 마무리. 소모성 = consume(소비하면 확인도 된 것), 비소모성 = acknowledge만(다시 못 사게 보유로 남는다).
// raw = verifyOneStore의 raw(_env·consumptionState·acknowledgeState) - 이미 끝난 건 다시 안 부른다. 성공 true.
// deno-lint-ignore no-explicit-any
export async function finishOneStoreWeb(productId: string, purchaseToken: string, nonConsumable: boolean, raw: any) {
  if (nonConsumable ? raw?.acknowledgeState === 1 || raw?.consumptionState === 1 : raw?.consumptionState === 1) return true;
  const path = nonConsumable ? `${purchasePath(productId, purchaseToken, "all")}/acknowledge` : `${purchasePath(productId, purchaseToken)}/consume`;
  const r = await oneCall("web", raw?._env ?? "prod", path, "POST", {});
  return r.status === 200 && r.body?.result?.code === "Success";
}

// 목록 API 공통(voided·unconfirmed): 최대 과거 1개월, continuationKey로 이어 받기. 문서 예시 키에 공백이 붙어 있어 둘 다 받는다.
// 테스트 결제를 받는 동안은 양쪽 환경을 다 본다 - 한쪽이 실패해도 다른 쪽 목록은 돌려주고 실패는 errors로.
// deno-lint-ignore no-explicit-any
async function listAll(app: OneApp, path: string, key: string, sinceMs: number, untilMs: number) {
  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  const errors: string[] = [];
  for (const env of prodOnly(app) ? ["prod"] : ["prod", "test"]) {
    try {
      let next = "";
      for (let page = 0; page < 50; page++) {
        const q = new URLSearchParams({ startTime: String(sinceMs), endTime: String(untilMs), maxResults: "100" });
        if (next) q.set("continuationKey", next);
        const r = await oneCall(app, env, `${path}?${q}`);
        if (r.status !== 200 || !r.body) throw new Error(`onestore ${path} ${r.status} ${JSON.stringify(r.body)}`);
        for (const v of r.body[key] ?? r.body[`${key} `] ?? []) items.push({ ...v, _env: env });
        next = r.body.continuationKey ?? "";
        if (!next) break;
      }
    } catch (e) {
      errors.push(`${env}: ${e}`);
    }
  }
  return { items, errors };
}

// 환불(취소) 목록 -> purchaseToken 목록(= 우리 purchases.order_id).
export async function onestoreVoided(sinceMs: number, untilMs = Date.now(), app: OneApp = "android") {
  const { items, errors } = await listAll(app, "/voided-purchases", "voidedPurchaseList", sinceMs, untilMs);
  return { tokens: items.map((v) => v?.purchaseToken).filter((t) => typeof t === "string") as string[], errors };
}

// 웹: 소비·확인 안 된 구매(3일 지나면 자동 취소). [{productId, purchaseToken, purchaseId, developerPayload, purchaseState, _env, ...}]
export function onestoreUnconfirmed(sinceMs: number, untilMs = Date.now()) {
  return listAll("web", "/unconfirmed-purchases", "unconfirmedPurchaseList", sinceMs, untilMs);
}

// ---------- PNS 서명(docs/onestore-web.md §5-1) ----------
// SHA512withRSA, 라이선스 키(base64 X.509 공개키). 서명한 문자열은 문서 예제 기준 "signature를 뺀 JSON을 다시 직렬화"
// (키 순서 그대로, 공백 없음, 한글·/ 이스케이프 없음 = JSON.parse 후 JSON.stringify). 원문 바이트에서 signature 칸만 지운 것도
// 맞춰 본다 - 어느 쪽이 맞았는지 돌려줘서 첫 실제 PNS 로그로 확인한다.
let licenseKey: { pem: string; key: CryptoKey } | null = null;
async function importLicenseKey(b64: string) {
  if (licenseKey?.pem === b64) return licenseKey.key;
  const der = Uint8Array.from(atob(b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("spki", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" }, false, ["verify"]);
  licenseKey = { pem: b64, key };
  return key;
}

export async function verifyPnsSignature(rawText: string, licenseKeyB64: string): Promise<"reserialized" | "raw" | null> {
  // deno-lint-ignore no-explicit-any
  let obj: any;
  try {
    obj = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (typeof obj?.signature !== "string") return null;
  const sig = Uint8Array.from(atob(obj.signature), (c) => c.charCodeAt(0));
  const key = await importLicenseKey(licenseKeyB64);
  const ok = (s: string) => crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(s));
  const { signature: _s, ...rest } = obj;
  if (await ok(JSON.stringify(rest))) return "reserialized";
  // 원문에서 "signature":"…" 칸과 그 앞(또는 뒤) 쉼표만 지운 것.
  const stripped = rawText.replace(/,\s*"signature"\s*:\s*"[^"]*"/, "").replace(/"signature"\s*:\s*"[^"]*"\s*,?/, "");
  if (stripped !== rawText && await ok(stripped)) return "raw";
  return null;
}
