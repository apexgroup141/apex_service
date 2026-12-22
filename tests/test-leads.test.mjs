// The owner's "TEST NOADS" / "TEST APEX" requests: site, Telegram and CRM as usual, no real ad conversion.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import vm from "node:vm";

import { META_PIXEL_ID } from "../meta-events.js";
import { testLeadKind } from "../test-leads.js";
import worker from "../worker.js";

const makeDb = () => {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(new URL("../migrations/", import.meta.url)).sort()) {
    db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  }
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { const r = db.prepare(sql).run(...values); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) })
  });
  return { db, DB: { prepare: (sql) => statement(sql) } };
};

// Sends one lead through the live host with Telegram and Meta stubbed.
const send = async (name, extraEnv = {}, { DB, db } = makeDb(), extra = {}) => {
  const telegram = [];
  const meta = [];
  const pending = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("https://graph.facebook.com/")) meta.push({ url: String(url), body: JSON.parse(options.body) });
    else telegram.push(JSON.parse(options.body).text);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://apexgroupwa.com/api/lead", {
      method: "POST",
      headers: { "content-type": "application/json", "CF-Connecting-IP": "198.51.100.7", "User-Agent": "UA" },
      body: JSON.stringify({
        name, phone: "+12535550123", email: "t@example.com", area: "Tacoma, WA 98402", service: "Heat pump installation",
        message: "checking the form", company: "", form_elapsed_ms: 40000, submission_id: "test-lead-0000000001", ...extra
      })
    }), {
      DB, TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c", META_PIXEL_ID, META_CAPI_ACCESS_TOKEN: "real-token", ...extraEnv
    }, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    return { response, data: await response.json(), telegram, meta, db, DB };
  } finally { globalThis.fetch = originalFetch; }
};

test("only the two agreed names are test requests; the CRM's rule files both as tests", () => {
  for (const name of ["TEST NOADS", "test noads Sergey", " Test No Ads", "TEST-NOADS"]) assert.equal(testLeadKind(name), "noads", name);
  for (const name of ["TEST APEX", "Test Apex 2", "test-apex"]) assert.equal(testLeadKind(name), "apex", name);
  for (const name of ["Maria Lopez", "Testa Apex", "Tess Noads", "Apex Test", "TEST", "", null]) assert.equal(testLeadKind(name), "", String(name));
  for (const name of ["TEST NOADS", "TEST-NOADS", " Test Apex 2"]) assert.match(name, /^\s*test\b/i); // isTestName in the app
});

test("a real lead still reports its Lead once and is confirmed", async () => {
  const r = await send("Maria Lopez");
  assert.deepEqual([r.response.status, r.data.ok, r.meta.length, r.telegram.length], [200, true, 1, 1]);
  assert.equal(r.data.test, undefined);
});

for (const [name, kind] of [["TEST NOADS", "noads"], ["TEST APEX", "apex"]]) {
  test(`${name}: saved and sent to Telegram, nothing to Meta, and the page gets no confirmation`, async () => {
    // META_TEST_EVENT_CODE does not make the real dataset safe: Meta counts those events too.
    const r = await send(name, { META_TEST_EVENT_CODE: "TEST123" });
    assert.deepEqual([r.response.status, r.data.ok, r.data.held, r.data.test], [202, false, true, kind]);
    assert.match(r.data.message, new RegExp(name));
    assert.equal(r.telegram.length, 1);
    assert.match(r.telegram[0], new RegExp(name));
    assert.equal(r.meta.length, 0);
    assert.deepEqual({ ...r.db.prepare("SELECT name, notify_status FROM leads").get() }, { name, notify_status: "sent" });
    // Pressed twice: still one lead, one message, still not a conversion.
    const again = await send(name, {}, r);
    assert.deepEqual([again.data.ok, again.data.test, again.telegram.length, again.meta.length], [false, kind, 0, 0]);
    assert.equal(r.db.prepare("SELECT COUNT(*) AS n FROM leads").get().n, 1);
  });
}

test("TEST APEX reports only to a separate Meta test dataset, when one is configured", async () => {
  const sandbox = { META_TEST_PIXEL_ID: "9998887776665", META_TEST_ACCESS_TOKEN: "sandbox-token", META_TEST_DATASET_CODE: "TEST777" };
  const r = await send("TEST APEX", sandbox);
  assert.equal(r.meta.length, 1);
  assert.match(r.meta[0].url, /\/9998887776665\/events$/);
  assert.equal(r.meta[0].body.access_token, "sandbox-token");
  assert.equal(r.meta[0].body.test_event_code, "TEST777");
  assert.equal(r.meta[0].body.data[0].event_name, "Lead");
  assert.equal(r.data.ok, false); // the browser tags stay silent all the same
  assert.equal((await send("TEST NOADS", sandbox)).meta.length, 0);
  // The real dataset can't be set as the test one by mistake.
  assert.equal((await send("TEST APEX", { ...sandbox, META_TEST_PIXEL_ID: META_PIXEL_ID })).meta.length, 0);
  // Real leads never use the test settings.
  const real = await send("Maria Lopez", sandbox);
  assert.ok(real.meta[0].url.includes(META_PIXEL_ID) && !real.meta[0].body.test_event_code);
});

test("every form treats the answer as 'received, no conversion'", () => {
  const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
  const start = script.indexOf("const outcome = (form, response, result, fallback)");
  const source = script.slice(start, script.indexOf("\n  };", start) + 5);
  const outcome = vm.runInNewContext(`const reset = () => {}; const forms = new Map(); const RETRY_MESSAGE = ""; ${source}; outcome`);
  const got = outcome(null, { status: 202 }, { ok: false, held: true, test: "noads", message: "TEST NOADS: received" }, "fallback");
  assert.equal(got.kind, "held");
  assert.equal(got.message, "TEST NOADS: received");
});

test("the Google Ads file never holds a test request, even with a result", async () => {
  const { db, DB } = makeDb();
  const add = db.prepare("INSERT INTO leads (name, phone, area, service, created_at, gclid, outcome, outcome_estimate_at) VALUES (?, '2535550100', 'Kent', 'AC', ?, ?, 'estimate', ?)");
  const now = new Date();
  for (const [name, gclid] of [["Maria Lopez", "realclick1"], ["TEST NOADS", "testclick1"], ["TEST APEX", "testclick2"]]) {
    add.run(name, new Date(now - 2 * 864e5).toISOString(), gclid, now.toISOString().slice(0, 10));
  }
  const response = await worker.fetch(new Request("https://apexgroupwa.com/api/admin/google-ads-conversions.csv", {
    headers: { Authorization: "Bearer local-admin-token" }
  }), { DB, ADMIN_TOKEN: "local-admin-token" }, { waitUntil() {} });
  const csv = await response.text();
  assert.equal(response.status, 200, csv);
  assert.match(csv, /realclick1/);
  assert.doesNotMatch(csv, /testclick/);
});
