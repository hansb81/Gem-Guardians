// 토스 서버 조회(docs/server.md §7-3, 원스토어는 onestore.ts). 결과 status = verified|refunded|invalid|pending + raw(마켓 응답).
// 연결·인증 실패는 던진다 -> iap-verify가 'error'로 답하고 기기는 pendingVerify로 다시 묻는다.

export type StoreResult = { status: string; raw?: unknown };

// ---------- 토스 (앱인토스 서버 API, mTLS) ----------
// Secrets: TOSS_MTLS_CERT, TOSS_MTLS_KEY (콘솔 개발 > mTLS 인증서의 _public.crt / _private.key PEM 내용 그대로).
// Edge Runtime의 Deno.createHttpClient 클라이언트 인증서가 실제로 붙는 것 확인함(2026-11-09) -> §7-4 Worker 우회 불필요.
const TOSS_API = "https://apps-in-toss-api.toss.im/api-partner/v1/apps-in-toss/order/get-order-status";
// deno-lint-ignore no-explicit-any
let tossClient: any = null;

function tossHttp() {
  if (tossClient) return tossClient;
  const cert = Deno.env.get("TOSS_MTLS_CERT");
  const key = Deno.env.get("TOSS_MTLS_KEY");
  if (!cert || !key) throw new Error("toss mTLS secrets missing");
  // deno-lint-ignore no-explicit-any
  tossClient = (Deno as any).createHttpClient({ cert, key });
  return tossClient;
}

// 주문 상태 -> 우리 status. resultType이 SUCCESS가 아니면(실패도 HTTP 200) 던진다 - 한도 초과(4095) 포함.
// sku가 우리 상품과 다르면 invalid(다른 상품 주문으로 비싼 상품 받기 방지).
// deno-lint-ignore no-explicit-any
export function tossStatus(body: any, sku: string | null): StoreResult {
  if (body?.resultType !== "SUCCESS") throw new Error(`toss ${body?.resultType} ${JSON.stringify(body?.error ?? null)}`);
  const s = body.success ?? {};
  if (s.status === "ERROR") throw new Error(`toss status ERROR ${s.reason ?? ""}`);
  if (sku && s.sku && s.sku !== sku) return { status: "invalid", raw: s };
  const status = s.status === "PURCHASED" || s.status === "PAYMENT_COMPLETED" ? "verified"
    : s.status === "REFUNDED" ? "refunded"
    : s.status === "ORDER_IN_PROGRESS" ? "pending"
    : "invalid"; // NOT_FOUND, MINIAPP_MISMATCH, FAILED
  return { status, raw: s };
}

export async function verifyToss(orderId: string, sku: string | null): Promise<StoreResult> {
  const res = await fetch(TOSS_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId }),
    client: tossHttp(),
    signal: AbortSignal.timeout(8000),
  } as RequestInit);
  if (res.status >= 500) throw new Error(`toss http ${res.status}`);
  return tossStatus(await res.json().catch(() => null), sku);
}
