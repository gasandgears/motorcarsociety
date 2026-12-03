import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function load(path, mocks = {}) {
  const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    fileName: path,
  });
  const exports = {};
  new Function("exports", "require", outputText)(exports, (id) => {
    if (!(id in mocks)) throw new Error("Unexpected import " + id);
    return mocks[id];
  });
  return exports;
}
const recovery = await load("lib/password-recovery.ts");
const recoveryUrl = "https://www.collectorlegacy.com/auth/callback?next=/reset-password";
const user = { id: "member-1" };
const recoveryResponse = { data: { session: { user }, redirectType: "recovery", user }, error: null };
const ordinaryResponse = { data: { session: { user }, redirectType: null, user }, error: null };
const failedResponse = { data: { session: null }, error: new Error("invalid") };
const mockRedirect = (target, init) => {
  const cookies = new Map();
  return { target, init, cookies };
};

async function run(url, reply) {
  const calls = [];
  const mod = await load("app/auth/callback/route.ts", {
    "next/server": { NextResponse: { redirect: mockRedirect } },
    "@/lib/supabase/server": { createUserClient: async () => ({ auth: {
      exchangeCodeForSession: async (...args) => { calls.push(["code", ...args]); return reply; },
      verifyOtp: async (...args) => { calls.push(["otp", ...args]); return reply; },
    } }) },
    "@/lib/safe-return-path": { safeReturnPath: (path) => path ?? "/" },
    "@/lib/password-recovery": recovery,
  });
  return { result: await mod.GET(new Request(url)), calls };
}

test("valid recovery uses matching flow and redirects to clean, standalone password form", async () => {
  const { result, calls } = await run(recoveryUrl + "&code=test&sb_flow_id=test-flow", recoveryResponse);
  assert.deepEqual(calls, [["code", "test", { flowId: "test-flow" }]]);
  assert.equal(result.target.href, "https://www.collectorlegacy.com/reset-password");
  assert.equal(result.init.headers["Cache-Control"], "no-store");
  assert.equal(result.cookies.get(recovery.recoveryCookie), user.id);
  assert.equal(recovery.recoveryCookieOptions.httpOnly, true);
  assert.equal(recovery.recoveryCookieOptions.secure, true);
});

test("when Supabase falls back to the homepage, recovery is identified from the verified code", async () => {
  const callback = recovery.recoveryCallbackPath({ code: "valid-code", sb_flow_id: "flow", next: "https://untrusted.example" });
  assert.equal(callback, "/auth/callback?code=valid-code&sb_flow_id=flow");
  const { result } = await run("https://www.collectorlegacy.com" + callback, recoveryResponse);
  assert.equal(result.target.pathname, "/reset-password");
});

test("older same-host recovery links without a flow id still work", async () => {
  const { result, calls } = await run(recoveryUrl + "&code=test", recoveryResponse);
  assert.deepEqual(calls, [["code", "test", undefined]]);
  assert.equal(result.target.pathname, "/reset-password");
});

test("a recovery TokenHash is verified with Supabase before any password form is opened", async () => {
  const { result, calls } = await run("https://www.collectorlegacy.com/auth/callback?type=recovery&token_hash=test-hash", recoveryResponse);
  assert.deepEqual(calls, [["otp", { token_hash: "test-hash", type: "recovery" }]]);
  assert.equal(result.target.pathname, "/reset-password");
});

test("missing, expired and ordinary sign-in codes cannot open the password form", async () => {
  for (const [url, reply] of [
    [recoveryUrl, undefined],
    [recoveryUrl + "&code=test", failedResponse],
    [recoveryUrl + "&code=test", ordinaryResponse],
    ["https://www.collectorlegacy.com/auth/callback?code=test", failedResponse],
  ]) {
    const { result } = await run(url, reply);
    assert.equal(result.target.pathname + result.target.search, recovery.invalidRecoveryPath);
    assert.equal(result.cookies.size, 0);
  }
  assert.equal(recovery.recoveryCallbackPath({ token_hash: "value", type: "signup" }), null);
});

test("ordinary sign-in callbacks keep their original same-origin destination", async () => {
  const { result } = await run("https://www.collectorlegacy.com/auth/callback?next=/registry&code=test", ordinaryResponse);
  assert.equal(result.target.pathname, "/registry");
  assert.equal(result.cookies.size, 0);
});

test("an already signed-in member without a matching recovery marker does not see a password form", async () => {
  async function render(marker, activeUser) {
    const go = (path) => { throw new Error(path); };
    const mod = await load("app/reset-password/page.tsx", {
      "next/headers": { cookies: async () => ({ get: () => marker ? { value: marker } : undefined }) },
      "next/navigation": { redirect: go },
      "@/lib/supabase/server": { createUserClient: async () => ({ auth: { getUser: async () => ({ data: { user: activeUser } }) } }) },
      "@/lib/password-recovery": recovery,
      "./reset-password-form": { default: "reset-form" },
      "react/jsx-runtime": { jsx: (type) => type },
    });
    return mod.default({ searchParams: Promise.resolve({}) });
  }
  await assert.rejects(() => render(undefined, user), /reset=invalid/);
  await assert.rejects(() => render("different-user", user), /reset=invalid/);
  assert.equal(await render(user.id, user), "reset-form");
});

test("save returns via local sign-out and a verified confirmation on the sign-in page", async () => {
  const content = await readFile(new URL("../app/reset-password/reset-password-form.tsx", import.meta.url), "utf8");
  assert.match(content, /password !== confirmation/);
  assert.match(content, /auth\.updateUser\(\{ password \}\)/);
  assert.match(content, /window\.location\.replace\("\/auth\/signout\?return_to=%2Fsignin%3Freset%3Dupdated"\)/);
  const calls = [];
  const mod = await load("app/auth/signout/route.ts", {
    "next/server": { NextResponse: { redirect: mockRedirect } },
    "@/lib/supabase/server": { createUserClient: async () => ({ auth: { signOut: async (...args) => { calls.push(args); return { error: null }; } } }) },
    "@/lib/safe-return-path": { safeReturnPath: (path) => path ?? "/" },
    "@/lib/password-recovery": recovery,
  });
  const result = await mod.GET(new Request("https://www.collectorlegacy.com/auth/signout?return_to=%2Fsignin%3Freset%3Dupdated"));
  assert.deepEqual(calls, [[{ scope: "local" }]]);
  assert.equal(result.target.pathname + result.target.search, "/signin?reset=updated");
  assert.equal(result.cookies.get(recovery.recoveryCookie), "");
});
