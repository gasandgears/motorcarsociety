import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../lib/registry-share-email.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exports = {};
new Function("exports", compiled)(exports);
const { formatRegistryShareEmail } = exports;
const link = "https://www.collectorlegacy.com/car-share/" + "a".repeat(43);

test("an actual HTTPS email anchor and plain-text fallback open only the token-bound car", () => {
  const email = formatRegistryShareEmail({ title: "A & B", note: "Look <here>\r\nThanks", link });
  assert.match(email.html, /<a href="https:\/\/www\.collectorlegacy\.com\/car-share\/[a-z]{43}"[^>]*>Interested in this car<\/a>/);
  assert.equal((email.html.match(/href="/g) || []).length, 2);
  assert.match(email.html, /A &amp; B/);
  assert.match(email.html, /Look &lt;here&gt;<br>Thanks/);
  assert.ok(email.text.includes(link));
  assert.ok(email.text.includes("Look <here>"));
  assert.doesNotMatch(email.html, /mailto:|\/respond|<form/);
});

test("never format a destination outside the canonical one-car page", () => {
  for (const invalid of [
    link.replace("collectorlegacy.com", "invalid.example"),
    link.replace("https:", "http:"),
    link + "?car=all",
    link + "#tracking",
    link + "/respond",
   ]) assert.throws(() => formatRegistryShareEmail({ title: "Car", note: "", link: invalid }));
});
