import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { handleCrmFeed, legacyLabels } from "../crm-feed.js";
import worker from "../worker.js";

// D1-like wrapper over an in-memory SQLite database with the site's real migrations.
const makeEnv = () => {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(new URL("../migrations/", import.meta.url)).sort()) {
    db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  }
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      return {
        bind(...a) { args = a; return this; },
        async all() { return { results: stmt.all(...args) }; },
        async first() { return stmt.get(...args) ?? null; },
        async run() { const r = stmt.run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; }
      };
    }
  };
  return { db, env: { DB } };
};

const call = (env, method, path, body) => handleCrmFeed(new Request(`https://crm-feed.internal${path}`, {
  method, body: body ? JSON.stringify(body) : undefined
}), env).then((r) => r.json());

const seed = (db) => db.exec(`
  INSERT INTO leads (id, name, phone, area, service, message, page, user_agent, ip, created_at, notify_status, notify_payload, utm_source, utm_medium, utm_campaign, gclid)
  VALUES
   (1, 'Old Lead', '2535550101', 'Tacoma 98402', 'Heat pump', 'hi', '/', 'UA', '1.2.3.4', '2026-12-01T10:00:00Z', NULL, NULL, NULL, NULL, NULL, 'abcdefghij'),
   (2, 'Held Spam', '2535550102', 'Kent', 'Furnace service', 'x', '/', 'UA', '1.2.3.4', '2026-12-02T10:00:00Z', 'held', NULL, NULL, NULL, NULL, NULL),
   (3, 'TEST Apex', '2535550103', 'Puyallup 98371', 'Furnace service', 'm', '/get-estimate', 'UA', '1.2.3.4', '2026-12-21T07:21:00Z', 'sent',
    '<b>New Apex HVAC request</b>\n<b>Source: Meta / paid_social</b>\n<b>Campaign: apex_furnace_winter_2026</b>\n<b>Ad: efficient_v1</b>\n<b>Ad page version: efficient</b>', 'meta', 'paid_social', 'apex_furnace_winter_2026', NULL);
`);

test("the feed answers only on the private host", async () => {
  const { env } = makeEnv();
  assert.equal(await handleCrmFeed(new Request("https://apexgroupwa.com/leads"), env), null);
  const res = await worker.fetch(new Request("https://apexgroupwa.com/leads"), { ...env, ASSETS: { fetch: () => new Response("asset") } }, { waitUntil() {} });
  assert.notEqual(res.headers.get("Content-Type"), "application/json; charset=utf-8");
});

test("lists leads after a cursor without IP, browser or notification text, and marks held ones", async () => {
  const { env, db } = makeEnv();
  seed(db);
  const page = await call(env, "GET", "/leads?after=0&limit=2");
  assert.deepEqual(page.leads.map((l) => l.id), [1, 2]);
  assert.equal(page.more, true);
  assert.equal(page.leads[1].held, true);
  const text = JSON.stringify(page);
  assert.ok(!text.includes("1.2.3.4") && !text.includes("UA") && !text.includes("notify_payload"));
  const next = await call(env, "GET", "/leads?after=2&ids=2,99");
  assert.deepEqual(next.leads.map((l) => l.id).sort(), [2, 3]);
  assert.deepEqual(next.missing, [99]);
  const meta = next.leads.find((l) => l.id === 3).attribution;
  assert.equal(meta.utm_content, "efficient_v1");
  assert.equal(meta.apex_offer, "efficient");
  assert.equal(meta.utm_campaign, "apex_furnace_winter_2026");
});

test("structured ad labels win over the old notification text", async () => {
  const { env, db } = makeEnv();
  seed(db);
  db.exec("UPDATE leads SET utm_content = 'standard_v1', apex_offer = 'standard' WHERE id = 3");
  const { leads } = await call(env, "GET", "/leads?after=2");
  assert.equal(leads[0].attribution.utm_content, "standard_v1");
  assert.equal(leads[0].attribution.apex_offer, "standard");
});

test("legacy labels read only labelled lines", () => {
  assert.deepEqual(legacyLabels("<b>Ad:</b> urgent_v2\nAd page version: urgent"), { utm_content: "urgent_v2", utm_term: null, apex_offer: "urgent" });
  assert.deepEqual(legacyLabels("Message: Ad: nope"), { utm_content: null, utm_term: null, apex_offer: null });
});

test("sets a result like the admin page, marks it as set by the app, lists changes", async () => {
  const { env, db } = makeEnv();
  seed(db);
  const bad = await call(env, "POST", "/outcome", { id: 1, outcome: "sold" });
  assert.match(bad.error, /date the job was sold/);
  const ok = await call(env, "POST", "/outcome", { id: 1, outcome: "sold", estimateAt: "2026-12-05", soldAt: "2026-12-06", soldValue: 5200 });
  assert.equal(ok.ok, true);
  const row = db.prepare("SELECT outcome, outcome_sold_value, outcome_source FROM leads WHERE id = 1").get();
  assert.deepEqual({ ...row }, { outcome: "sold", outcome_sold_value: 5200, outcome_source: "crm" });
  const { outcomes } = await call(env, "GET", "/outcomes?since=2000-01-01T00:00:00Z");
  assert.equal(outcomes.length, 1);
  assert.equal((await call(env, "POST", "/outcome", { id: 999, outcome: "lost" })).error, "Lead not found");
});

test("a new lead keeps its ad labels in their own columns", async () => {
  const { insertLead } = await import("../lead-delivery.js");
  const { env, db } = makeEnv();
  const { id } = await insertLead(env, {
    name: "Meta Lead", email: "", phone: "2535550109", area: "98371", service: "Furnace service", message: "",
    page: "/get-estimate", userAgent: "UA", ip: "1.1.1.1", createdAt: "2026-12-21T16:05:00.000Z", submissionId: "abcdefabcdefabcdef12",
    attribution: { utm_source: "meta", utm_medium: "paid_social", utm_campaign: "apex_furnace_winter_2026", utm_content: "urgent_v1", utm_term: null, apex_offer: "urgent", attributed_at: "2026-12-21T16:00:00.000Z" }
  }, "text");
  const row = db.prepare("SELECT utm_content, apex_offer, notify_status FROM leads WHERE id = ?").get(id);
  assert.deepEqual({ ...row }, { utm_content: "urgent_v1", apex_offer: "urgent", notify_status: "pending" });
});

test("releases a held lead quietly, once, and says why it was held", async () => {
  const { env, db } = makeEnv();
  seed(db);
  db.exec("UPDATE leads SET notify_last_error = 'Possible spam, not sent to Telegram: fast; link (score 5)' WHERE id = 2");
  const before = await call(env, "GET", "/leads?after=1&limit=1");
  assert.equal(before.leads[0].held_reason, "fast; link (score 5)");
  assert.deepEqual(await call(env, "POST", "/release", { id: 2 }), { ok: true, released: true });
  const row = db.prepare("SELECT notify_status, notify_sent_at FROM leads WHERE id = 2").get();
  assert.equal(row.notify_status, "released");
  assert.equal(row.notify_sent_at, null);
  const after = await call(env, "GET", "/leads?after=1&limit=1");
  assert.equal(after.leads[0].held, false);
  assert.equal(after.leads[0].held_reason, null);
  assert.deepEqual(await call(env, "POST", "/release", { id: 2 }), { ok: true, released: false });
  assert.deepEqual(await call(env, "POST", "/release", { id: 1 }), { ok: true, released: false });
  assert.equal(db.prepare("SELECT notify_status FROM leads WHERE id = 1").get().notify_status, null);
  assert.equal((await call(env, "POST", "/release", { id: 99 })).error, "Lead not found");
});
