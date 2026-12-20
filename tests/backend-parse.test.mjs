import test from "node:test";
import assert from "node:assert/strict";
import worker from "../backend/src/index.js";

test("POST /api/receipt/parse returns structured receipt", async () => {
  const request = new Request("http://localhost/api/receipt/parse", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": "http://localhost:5173"
    },
    body: JSON.stringify({
      text: "KEDAI KOPI ABC\nTRX-001\n19/12/2026\nKopi Susu 18.000\nRoti Bakar 15.000\nSubtotal 33.000\nPajak 3.300\nTotal 36.300",
      ocr: { confidence: 88 }
    })
  });

  const response = await worker.fetch(request, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");

  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.receipt.merchant.name, "KEDAI KOPI ABC");
  assert.equal(body.receipt.transaction.reference, "TRX-001");
  assert.equal(body.receipt.items.length, 2);
  assert.deepEqual(body.receipt.items.map(i => i.total_price), [18000, 15000]);
  assert.equal(body.receipt.summary.subtotal, 33000);
  assert.equal(body.receipt.summary.tax, 3300);
  assert.equal(body.receipt.summary.total, 36300);
});

test("POST /api/receipt/parse validates bad payloads and disallowed origin", async () => {
  const bad = await worker.fetch(new Request("http://localhost/api/receipt/parse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "   " })
  }), {});
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("x-content-type-options"), "nosniff");
  assert.equal(bad.headers.get("cache-control"), "no-store");

  const tooLarge = await worker.fetch(new Request("http://localhost/api/receipt/parse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "x".repeat(70000) })
  }), {});
  assert.equal(tooLarge.status, 413);

  const disallowed = await worker.fetch(new Request("http://localhost/api/receipt/parse", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Origin": "https://evil.example" },
    body: JSON.stringify({ text: "Kopi 10.000" })
  }), {});
  assert.equal(disallowed.status, 403);
});

test("OPTIONS preflight allows localhost origin and blocks unknown origin", async () => {
  const ok = await worker.fetch(new Request("http://localhost/api/receipt/parse", {
    method: "OPTIONS",
    headers: { "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST" }
  }), {});
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:5173");

  const bad = await worker.fetch(new Request("http://localhost/api/receipt/parse", {
    method: "OPTIONS",
    headers: { "Origin": "https://evil.example", "Access-Control-Request-Method": "POST" }
  }), {});
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
});

test("same-origin requests are allowed without an explicit allowlist entry", async () => {
  const origin = "https://patungin.example.workers.dev";
  const response = await worker.fetch(new Request(`${origin}/api/receipt/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Origin": origin },
    body: JSON.stringify({ text: "Kopi Susu 18.000\nSubtotal 18.000\nTotal 18.000" })
  }), { ALLOWED_ORIGINS: "https://patungin.pages.dev" });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  const body = await response.json();
  assert.equal(body.receipt.items.length, 1);
});

test("configured production origin is allowed and other origins are blocked", async () => {
  const env = { ALLOWED_ORIGINS: "https://patungin.pages.dev, https://patungin.example.com" };
  const allowed = await worker.fetch(new Request("https://patungin-api.example.workers.dev/api/health", {
    headers: { Origin: "https://patungin.pages.dev" }
  }), env);

  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://patungin.pages.dev");

  const blocked = await worker.fetch(new Request("https://patungin-api.example.workers.dev/api/health", {
    headers: { Origin: "https://evil.example" }
  }), env);

  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
});
