export const recoveryCookie = "__Host-mcs-password-recovery";
export const recoveryCookieOptions = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: 900 };
export const invalidRecoveryPath = "/signin?mode=forgot&reset=invalid";

type Query = Record<string, string | string[] | undefined>;
export function recoveryCallbackPath(query: Query, recoveryPage = false) {
  const params = new URLSearchParams();
  if (typeof query.code === "string" && query.code) params.set("code", query.code);
  if (typeof query.sb_flow_id === "string" && query.sb_flow_id && params.has("code")) params.set("sb_flow_id", query.sb_flow_id);
  if (query.type === "recovery" && typeof query.token_hash === "string" && query.token_hash && !params.has("code")) {
    params.set("token_hash", query.token_hash);
    params.set("type", "recovery");
  }
  if (!params.has("code") && !params.has("token_hash")) return null;
  if (recoveryPage || query.type === "recovery") params.set("next", "/reset-password");
  return `/auth/callback?${params.toString()}`;
}
