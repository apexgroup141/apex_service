// Telegram buttons on request notifications and the private channel the Apex app uses for the bot.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { handleCrmFeed } from "../crm-feed.js";
import { sendTelegramMessage } from "../lead-delivery.js";
import { WEBHOOK_URL, newLeadKeyboard } from "../telegram-crm.js";

const makeEnv = ({ migrate = true } = {}) => {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(new URL("../migrations/", import.meta.url)).sort()) {
    if (!migrate && file.startsWith("0009")) continue;
    db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  }
  db.exec("INSERT INTO leads (id, name, phone, service, created_at) VALUES (53, 'Local Test', '+12535550123', 'Heat pump', '2026-12-21T10:00:00Z')");
  const DB = { prepare(sql) {
    const stmt = db.prepare(sql);
    let args = [];
    return {
      bind(...a) { args = a; return this; },
      async all() { return { results: stmt.all(...args) }; },
      async first() { return stmt.get(...args) ?? null; },
      async run() { const r = stmt.run(...args); return { meta: { changes: r.changes } }; }
    };
  } };
  return { db, env: { DB, TELEGRAM_BOT_TOKEN: "local-bot-token", TELEGRAM_CHAT_ID: "-1001" } };
};
const bot = (t, answer) => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const method = String(url).split("/").pop();
    const body = JSON.parse(options.body);
    calls.push({ method, body });
    const [status, data] = answer(method, body, calls.length) || [200, { ok: true, result: { message_id: 77 } }];
    return new Response(JSON.stringify(data), { status });
  };
  t.after(() => { globalThis.fetch = original; });
  return calls;
};
const feed = (env, method, path, body) => handleCrmFeed(new Request(`https://crm-feed.internal${path}`, { method, body: body && JSON.stringify(body) }), env).then((r) => r.json());
const switchOn = (db) => db.exec("INSERT INTO telegram_state (key, value) VALUES ('buttons', 'on')");

test("no buttons until they are switched on, and none before the migration", async (t) => {
  const calls = bot(t, () => null);
  const a = makeEnv();
  await sendTelegramMessage(a.env, "hi", { leadId: 53 });
  assert.equal(calls[0].body.reply_markup, undefined);
  assert.equal(a.db.prepare("SELECT tg_message_id AS m FROM leads WHERE id = 53").get().m, 77);
  const b = makeEnv({ migrate: false });
  await sendTelegramMessage(b.env, "hi", { leadId: 53 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.reply_markup, undefined);
});

test("with buttons on, the request gets them; if Telegram refuses them the plain text still goes once", async (t) => {
  let refuse = false;
  const calls = bot(t, (_m, body) => (refuse && body.reply_markup ? [400, { ok: false, description: "BUTTON_DATA_INVALID" }] : null));
  const { db, env } = makeEnv();
  switchOn(db);
  await sendTelegramMessage(env, "hi", { leadId: 53 });
  assert.deepEqual(calls[0].body.reply_markup, newLeadKeyboard(53));
  await sendTelegramMessage(env, "note about files");
  assert.equal(calls[1].body.reply_markup, undefined);
  refuse = true;
  await sendTelegramMessage(env, "hi", { leadId: 53 });
  assert.equal(calls.length, 4);
  assert.equal(calls[3].body.reply_markup, undefined);
  assert.equal(calls[3].body.text, "hi");
});

test("a Telegram outage is not retried without buttons (the queue does that)", async (t) => {
  const calls = bot(t, () => [500, { ok: false }]);
  const { db, env } = makeEnv();
  switchOn(db);
  await assert.rejects(sendTelegramMessage(env, "hi", { leadId: 53 }), /500/);
  assert.equal(calls.length, 1);
});

test("button data fits Telegram's 64-byte limit and carries no customer data", () => {
  for (const b of newLeadKeyboard(123456789).inline_keyboard.flat()) {
    if (b.callback_data) assert.ok(new TextEncoder().encode(b.callback_data).length <= 64);
    assert.match(b.callback_data || b.url, /^(s123456789:[a-z]|https:\/\/app\.apexgroupwa\.com\/\?(lead|estimate)=s123456789)$/);
  }
});

test("the app can only send, edit buttons and answer a press; 'group' becomes the owner's group", async (t) => {
  const calls = bot(t, () => null);
  const { env } = makeEnv();
  const ok = await feed(env, "POST", "/telegram/call", { method: "sendMessage", params: { chat_id: "group", text: "x" } });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].body.chat_id, "-1001");
  for (const method of ["deleteWebhook", "setWebhook", "getUpdates", "deleteMessage", "../x"]) {
    assert.equal((await feed(env, "POST", "/telegram/call", { method, params: {} })).ok, false);
  }
  assert.equal(calls.length, 1);
});

test("connecting sets the app's webhook with a secret that only the website can check", async (t) => {
  let hookUrl = "";
  const calls = bot(t, (method, body) => {
    if (method === "getWebhookInfo") return [200, { ok: true, result: { url: hookUrl, pending_update_count: 0 } }];
    if (method === "getMe") return [200, { ok: true, result: { username: "apex_test_bot" } }];
    if (method === "setWebhook") hookUrl = body.url;
    if (method === "deleteWebhook") hookUrl = "";
    return [200, { ok: true, result: true }];
  });
  const { env } = makeEnv();
  assert.deepEqual(await feed(env, "POST", "/telegram/setup", { on: true }), { ok: true });
  const set = calls.find((c) => c.method === "setWebhook").body;
  assert.equal(set.url, WEBHOOK_URL);
  assert.match(set.secret_token, /^[0-9a-f]{64}$/);
  assert.ok(!set.secret_token.includes(env.TELEGRAM_BOT_TOKEN));
  assert.deepEqual(await feed(env, "POST", "/telegram/check", { secret: set.secret_token }), { ok: true, group_id: "-1001" });
  assert.deepEqual(await feed(env, "POST", "/telegram/check", { secret: "0".repeat(64) }), { ok: false });
  assert.deepEqual(await feed(env, "POST", "/telegram/check", {}), { ok: false });
  const st = await feed(env, "GET", "/telegram/status");
  assert.equal(st.connected && st.buttons, true);
  assert.equal(st.bot, "apex_test_bot");
  assert.ok(!JSON.stringify(st).includes(env.TELEGRAM_BOT_TOKEN) && !JSON.stringify(st).includes(set.secret_token));
  await feed(env, "POST", "/telegram/setup", { on: false });
  assert.equal(hookUrl, "");
  assert.equal((await feed(env, "GET", "/telegram/status")).buttons, false);
});

test("a webhook of another service is never replaced or removed", async (t) => {
  const calls = bot(t, (method) => (method === "getWebhookInfo" ? [200, { ok: true, result: { url: "https://other.example/hook" } }] : null));
  const { env } = makeEnv();
  assert.equal((await feed(env, "POST", "/telegram/setup", { on: true })).ok, false);
  await feed(env, "POST", "/telegram/setup", { on: false });
  assert.ok(!calls.some((c) => c.method === "setWebhook" || c.method === "deleteWebhook"));
});
