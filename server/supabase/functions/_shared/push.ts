// hello push {info, ad, adAt} 검사 - 모양이 틀리면 null(무시). adAt = 동의 시각 ISO(철회면 null).
export function pushOf(p: unknown) {
  if (!p || typeof p !== "object") return null;
  const { info, ad, adAt } = p as Record<string, unknown>;
  if (typeof info !== "boolean" || typeof ad !== "boolean") return null;
  let at: string | null = null;
  if (ad && typeof adAt === "string" && adAt.length <= 40 && Number.isFinite(Date.parse(adAt))) at = new Date(Date.parse(adAt)).toISOString();
  return { push_info: info, push_ad: ad, push_ad_at: at };
}
