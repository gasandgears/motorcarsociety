import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function load(path, modules) {
  const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)(id => {
    if (!(id in modules)) throw new Error("Unexpected import: " + id);
    return modules[id];
  }, exports);
  return exports;
}

test("private email invites have distinct links; interest leaves one open and decline only disables its own", async (t) => {
  const carId = "5dc7cb1d-9549-490a-b660-ae4a5d99bb19";
  const exampleVin = "1HGCM82633A004352";
  const car = { id: carId, year: "1964", make: "Example", model: `Coupe, VIN ${exampleVin}`, vin: exampleVin, exterior_color: "Red", status: "review", visibility: "private", updated_at: Date.now(), seller_email: "private@example.test" };
  const data = { cars: [car], car_files: [], car_introductions: [] };
  const client = { from(table) {
    const filters = [];
    let mode = "select", write, count = false;
    const q = {
      select(_columns, params) { count = Boolean(params?.count); return q; },
      insert(payload) { mode = "insert"; write = payload; return q; },
      update(payload) { mode = "update"; write = payload; return q; },
      eq(key, value) { filters.push(row => key === "car->>channel" ? row.car?.channel === value : key === "car" ? JSON.stringify(row.car) === value : row[key] === value); return q; },
      in(key, values) { filters.push(row => values.includes(row[key])); return q; },
      is(key, value) { filters.push(row => (row[key] ?? null) === value); return q; },
      gt(key, value) { filters.push(row => row[key] > value); return q; },
      gte(key, value) { filters.push(row => row[key] >= value); return q; },
      order() { return q; }, limit() { return q; },
      maybeSingle() { return Promise.resolve(run(true)); },
      then(resolve, reject) { return Promise.resolve(run(false)).then(resolve, reject); },
    };
    function run(single) {
      const rows = data[table].filter(item => filters.every(f => f(item)));
      if (mode === "insert") data[table].push(write);
      if (mode === "update") rows.forEach(row => Object.assign(row, write));
      return { data: single ? rows[0] ?? null : rows, error: null, count: count ? rows.length : undefined };
    }
    return q;
  } };
  const actualCrypto = await import("node:crypto");
  const share = await load("lib/registry-share.ts", {
    "node:crypto": actualCrypto,
    "@/app/api/_lib": { db: () => client },
    "@/lib/registry-vin": await load("lib/registry-vin.ts", {}),
    "@/lib/registry-share-email": await load("lib/registry-share-email.ts", {}),
    "@/lib/registry-access": { canPreviewRegistryCar: c => c.status === "released" && ["public", "members", "private"].includes(c.visibility) },
  });
  const staff = { userId: "fixture-staff", email: "bbforcars@gmail.com", status: "approved", role: "admin" };
  assert.equal(share.canSendCarShare(staff), true);
  assert.equal(share.canSendCarShare({ ...staff, email: "other@example.test" }), true);
  assert.equal(share.canSendCarShare({ ...staff, role: "member" }), false);
  assert.equal(share.canSendCarShare({ ...staff, role: "barnaby" }), false);
  assert.equal(share.normalizeShareNote("  hello  "), "hello");
  assert.equal(share.normalizeShareNote("x".repeat(1001)), null);
  assert.equal(share.canSendCarShare({ ...staff, status: "pending" }), false);
  assert.equal(share.normalizeShareRecipient("one@example.test, two@example.test"), null);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(options.method, "POST");
    const payload = JSON.parse(options.body);
    assert.equal(payload.reply_to, staff.email);
    assert.doesNotMatch(payload.text, /private@example.test/);
    assert.ok(!payload.text.includes(exampleVin));
    assert.ok(!payload.html.includes(exampleVin));
    assert.match(payload.html, /href="https:\/\/www\.collectorlegacy\.com\/car-share\/[A-Za-z0-9_-]{43}"/);
    return Response.json({ id: "mock-resend-id" });
  });
  const oldKey = process.env.RESEND_API_KEY, oldFrom = process.env.INQUIRY_EMAIL_FROM;
  process.env.RESEND_API_KEY = "test-key";
  process.env.INQUIRY_EMAIL_FROM = "Registry <test@example.test>";
  t.after(() => {
    if (oldKey == null) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom == null) delete process.env.INQUIRY_EMAIL_FROM; else process.env.INQUIRY_EMAIL_FROM = oldFrom;
  });

  const endpoint = await load("app/api/registry/[id]/share/route.ts", {
    "@/lib/registry-share": share,
    "../../../_lib": {
      forbidden: () => new Response(null, { status: 403 }),
      unauthorized: () => new Response(null, { status: 401 }),
      getAuthenticatedUser: req => req.headers.get("x-test-staff") ? staff : null,
      getOrCreateAccount: async () => staff,
    },
  });
  const origin = "https://motorcarsociety.vercel.app";
  const url = origin + `/api/registry/${carId}/share`;
  const sharePost = (address, requestId, requestOrigin = origin, signedIn = true) =>
    endpoint.POST(new Request(url, { method: "POST", headers: { origin: requestOrigin, ...(signedIn ? { "x-test-staff": "yes" } : {}) }, body: JSON.stringify({ email: address, requestId, note: `Note includes VIN ${exampleVin}` }) }), { params: Promise.resolve({ id: carId }) });
  const requestId1 = "8306bc85-6a28-42aa-87f6-8027a54b1394", requestId2 = "8306bc85-6a28-42aa-87f6-8027a54b1395";
  assert.equal((await sharePost("a@example.test", requestId1, "https://unrelated.example")).status, 403);
  assert.equal((await sharePost("a@example.test", requestId1, origin, false)).status, 401);
  assert.equal((await sharePost("a@example.test", requestId1)).status, 200);
  assert.equal((await sharePost("b@example.test", requestId2)).status, 200);
  assert.equal((await sharePost("a@example.test", requestId1)).status, 200);
  assert.equal(fetch.mock.callCount(), 2);
  const tokens = fetch.mock.calls.map(call => JSON.parse(call.arguments[1].body).text.match(/\/car-share\/([\w-]+)/)[1]);
  assert.notEqual(tokens[0], tokens[1]);
  assert.equal(data.car_introductions[0].token_hash, createHash("sha256").update(tokens[0]).digest("hex"));
  assert.ok(!JSON.stringify(data.car_introductions).includes(tokens[0]));
  assert.equal((await share.openCarShare(tokens[0])).car.id, carId);
  assert.equal((await share.openCarShare(tokens[0])).car.vin, "");
  assert.ok(!JSON.stringify(await share.openCarShare(tokens[0])).includes(exampleVin));
  assert.deepEqual((await share.listShareVinRecipients(carId)).recipients, []);
  assert.equal(await share.setShareVinPermission(carId, requestId1, true, staff.userId), "inactive");
  assert.equal(share.canManageCarShareVin(staff), true);
  assert.equal(share.canManageCarShareVin({ ...staff, email: "deank@kirklanddigital.com" }), true);
  assert.equal(share.canManageCarShareVin({ ...staff, email: "dean@example.test" }), false);
  assert.equal(share.canManageCarShareVin({ ...staff, status: "pending" }), false);

  const response = await load("app/api/car-share/[token]/respond/route.ts", { "@/lib/registry-share": share });
  const choose = (token, decision, site = "same-origin") =>
    response.POST(new Request(origin + `/api/car-share/${token}/respond`, { method: "POST", headers: { origin: "null", "sec-fetch-site": site }, body: new URLSearchParams({ decision }) }), { params: Promise.resolve({ token }) });
  assert.equal((await choose(tokens[0], "no", "cross-site")).status, 403);
  assert.equal((await choose(tokens[0], "yes")).status, 303);
  assert.equal((await share.openCarShare(tokens[0])).response, "yes");
  assert.equal((await share.openCarShare(tokens[0])).car.vin, "");
  assert.equal((await share.listShareVinRecipients(carId)).recipients.length, 1);
  assert.equal(await share.setShareVinPermission(carId, requestId1, true, staff.userId), "saved");
  assert.equal((await share.openCarShare(tokens[0])).car.vin, exampleVin);
  assert.equal((await share.openCarShare(tokens[1])).car.vin, "");
  car.vin = "1HGCM82633A004353";
  assert.equal((await share.openCarShare(tokens[0])).car.vin, "");
  car.vin = exampleVin;
  assert.equal(await share.setShareVinPermission(carId, requestId1, false, staff.userId), "saved");
  assert.equal((await share.openCarShare(tokens[0])).car.vin, "");
  assert.equal((await choose(tokens[0], "no")).status, 303);
  assert.equal(await share.openCarShare(tokens[0]), null);
  assert.equal((await share.openCarShare(tokens[1])).car.id, carId);
  assert.equal((await choose(tokens[0], "yes")).status, 303);
  assert.equal(await share.openCarShare(tokens[0]), null);
  data.cars.length = 0;
  assert.equal(await share.openCarShare(tokens[1]), null);
});
