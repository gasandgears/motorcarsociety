import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../app/auth/callback/route.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const recoveryUrl = "https://registry.example/auth/callback?next=/reset-password";

async function run(url, response) {
  const calls = [];
  const mocks = {
    "next/server": { NextResponse: { redirect: (target, init) => ({ target, init }) } },
    "@/lib/supabase/server": {
      createUserClient: async () => ({ auth: { exchangeCodeForSession: async (...args) => {
        calls.push(args);
        return response;
      } } }),
    },
    "@/lib/safe-return-path": { safeReturnPath: (path) => path ?? "/" },
  };
  const exports = {};
  new Function("exports", "require", outputText)(exports, (id) => mocks[id]);
  return { result: await exports.GET(new Request(url)), calls };
}

test("valid recovery uses the matching flow and removes credentials from the destination", async () => {
  const { result, calls } = await run(recoveryUrl + "&code=test&sb_flow_id=test-flow", {
    data: { session: {}, redirectType: "recovery" }, error: null,
  });
  assert.deepEqual(calls, [["test", { flowId: "test-flow" }]]);
  assert.equal(result.target.href, "https://registry.example/reset-password");
  assert.equal(result.init.headers["Cache-Control"], "no-store");
});

test("existing recovery links without a flow id retain compatibility", async () => {
  const { result, calls } = await run(recoveryUrl + "&code=test", {
    data: { session: {}, redirectType: "recovery" }, error: null,
  });
  assert.deepEqual(calls, [["test", undefined]]);
  assert.equal(result.target.pathname, "/reset-password");
});

test("missing, invalid and non-recovery credentials do not open the password form", async () => {
  for (const [url, reply] of [
    [recoveryUrl, undefined],
    [recoveryUrl + "&code=test", { data: { session: null }, error: new Error("invalid") }],
    [recoveryUrl + "&code=test", { data: { session: {}, redirectType: null }, error: null }],
  ]) {
    const { result } = await run(url, reply);
    assert.equal(result.target.pathname + result.target.search, "/signin?mode=forgot&reset=invalid");
  }
});

test("ordinary sign-in callbacks retain their existing destination", async () => {
  const { result } = await run("https://registry.example/auth/callback?next=/registry&code=test", {
    data: { session: {}, redirectType: null }, error: null,
  });
  assert.equal(result.target.pathname, "/registry");
});
