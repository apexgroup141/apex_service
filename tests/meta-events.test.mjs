import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import vm from "node:vm";
import worker from "../worker.js";
import { TURNSTILE_VERIFY_URL } from "../lead-guard.js";
import { META_GRAPH_API_VERSION, META_PIXEL_ID, sendMetaEvents, viewContentForPath } from "../meta-events.js";
import { renderMetaPixelSnippet, renderPrivacyLink } from "../scripts/meta-pixel.mjs";

const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const TOKEN = "EAAtest-capi-token-0123456789";
const META_URL = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${META_PIXEL_ID}/events`;

const createD1 = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(read("migrations/0002_leads_and_call_clicks.sql"));
  db.exec(read("migrations/0003_add_email_to_leads.sql"));
  db.exec(read("migrations/0005_lead_delivery_and_attribution.sql"));
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => {
      const result = db.prepare(sql).run(...values);
      return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    },
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) })
  });
  return { db, binding: { prepare: (sql) => statement(sql) } };
};

// Stubs Telegram, Turnstile and Meta. meta(attempt) -> Response | throws.
const network = async (run, meta = () => new Response(JSON.stringify({ events_received: 1 }), { status: 200 })) => {
  const telegram = [];
  const metaCalls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url) === TURNSTILE_VERIFY_URL) {
      const ok = options.body.get("response") === "good-token";
      return new Response(JSON.stringify(ok ? { success: true } : { success: false }), { status: 200 });
    }
    if (String(url).startsWith("https://graph.facebook.com/")) {
      metaCalls.push({ url: String(url), body: JSON.parse(options.body) });
      return meta(metaCalls.length);
    }
    telegram.push(JSON.parse(options.body).text);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try { await run({ telegram, metaCalls }); } finally { globalThis.fetch = originalFetch; }
};

const ctx = () => {
  const pending = [];
  return { waitUntil: (promise) => pending.push(promise), done: () => Promise.all(pending) };
};

const env = (binding, extra = {}) => ({
  DB: binding,
  TELEGRAM_BOT_TOKEN: "local-test-token",
  TELEGRAM_CHAT_ID: "local-test-chat",
  TURNSTILE_SITE_KEY: "1x00000000000000000000BB",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  META_PIXEL_ID,
  META_CAPI_ACCESS_TOKEN: TOKEN,
  ...extra
});

let ipCounter = 0;
const postLead = async (environment, body, { headers = {}, host = "https://apexgroupwa.com" } = {}) => {
  const context = ctx();
  const response = await worker.fetch(new Request(`${host}/api/lead`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      referer: `${host}/get-estimate?utm_source=facebook&gclid=abc`,
      "CF-Connecting-IP": `198.51.100.${(ipCounter += 1) % 250}`,
      "User-Agent": "Mozilla/5.0 (iPhone) Test",
      ...headers
    },
    body: JSON.stringify(body)
  }), environment, context);
  await context.done();
  return response;
};

const realLead = (extra = {}) => ({
  name: "Maria Lopez",
  phone: "+12535550123",
  email: "maria@example.com",
  area: "123 Pine St, Spanaway, WA 98387",
  service: "Heat pump repair",
  message: "Our heat pump is blowing cold air since yesterday.",
  company: "",
  form_elapsed_ms: 48000,
  verification_attempt: 1,
  turnstile_token: "good-token",
  submission_id: `meta-lead-${Math.random().toString(36).slice(2, 12)}`,
  ...extra
});

const fbp = "fb.1.1765600000000.1234567890";
const fbc = "fb.1.1765600000000.IwAR0abcdefGHIJKLmnop";

test("ViewContent covers the service pages, their ad landing pages and the calculators only", () => {
  assert.deepEqual(viewContentForPath("/services/mini-splits"), { content_name: "Mini-Split Installation", content_category: "service_page" });
  assert.deepEqual(viewContentForPath("/services/heat-pumps"), { content_name: "Heat Pump Installation", content_category: "service_page" });
  assert.deepEqual(viewContentForPath("/services/furnaces"), { content_name: "Furnace Repair & Replacement", content_category: "service_page" });
  assert.deepEqual(viewContentForPath("/services/air-conditioning"), { content_name: "Air Conditioning", content_category: "service_page" });
  assert.equal(viewContentForPath("/services/repair-maintenance").content_name, "Repair & Maintenance");
  assert.equal(viewContentForPath("/services/ductwork").content_name, "Ductwork");
  assert.deepEqual(viewContentForPath("/instant-estimate/mini-split"), { content_name: "Mini-Split Installation", content_category: "price_calculator" });
  assert.deepEqual(viewContentForPath("/instant-estimate/heat-pump"), { content_name: "Heat Pump Installation", content_category: "price_calculator" });
  assert.equal(viewContentForPath("/landing/ac-repair").content_name, "Air Conditioning");
  assert.equal(viewContentForPath("/landing/hvac-maintenance").content_name, "Repair & Maintenance");
  for (const path of ["/", "/get-estimate", "/thank-you", "/privacy", "/blog/ductless-mini-split-review", "/areas/tacoma-heat-pump-installation", "/landing/rebates-financing", "/yard"]) {
    assert.equal(viewContentForPath(path), null, path);
  }
});

test("the pixel loads on the live site only, respects opt-out and sends no automatic events", () => {
  const live = "/(^|\\.)apexgroupwa\\.com$/i.test(location.hostname)";
  const snippet = renderMetaPixelSnippet("/services/mini-splits", live);
  assert.match(snippet, new RegExp(`fbq\\('init', '${META_PIXEL_ID}'\\)`));
  assert.match(snippet, /fbq\('set', 'autoConfig', false/);
  assert.match(snippet, /fbq\('track', 'PageView'\)/);
  assert.doesNotMatch(snippet, /noscript/);
  assert.doesNotMatch(snippet, /EAA|access_token/);
  assert.match(snippet, /"content_name":"Mini-Split Installation"/);
  assert.match(renderMetaPixelSnippet("/get-estimate", live), /apexMetaViewContent = null/);

  const run = ({ hostname, cookie = "", gpc = false }) => {
    const calls = [];
    const doc = { cookie, createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore: () => {} } }] };
    const context = { location: { hostname }, navigator: { globalPrivacyControl: gpc }, document: doc };
    context.window = context;
    vm.runInNewContext(`${snippet.replace(/<\/?script>|<!--[^>]*-->/g, "")}; window.__calls = typeof fbq === "function" ? JSON.stringify(fbq.queue.map((args) => [...args])) : null;`, context);
    calls.push(context.__calls);
    return { calls: context.__calls && JSON.parse(context.__calls), optOut: context.apexAdsOptOut };
  };
  assert.deepEqual(run({ hostname: "apexgroupwa.com" }).calls.map((args) => args[0] + ":" + args[1]), ["set:autoConfig", "init:" + META_PIXEL_ID, "track:PageView"]);
  assert.equal(run({ hostname: "localhost" }).calls, null);
  assert.equal(run({ hostname: "apexservice.example.workers.dev" }).calls, null);
  assert.equal(run({ hostname: "apexgroupwa.com", gpc: true }).calls, null);
  assert.equal(run({ hostname: "apexgroupwa.com", cookie: "a=1; apex_ads_optout=1" }).calls, null);
  assert.equal(run({ hostname: "apexgroupwa.com", cookie: "apex_ads_optout=1" }).optOut, true);
});

test("the pixel id is public config; the access token is in no source file", () => {
  assert.match(read("wrangler.jsonc"), new RegExp(`"META_PIXEL_ID": "${META_PIXEL_ID}"`));
  assert.doesNotMatch(read("wrangler.jsonc"), /META_CAPI_ACCESS_TOKEN"\s*:/);
  for (const file of ["meta-events.js", "worker.js", "script.js", "instant-estimate.js", "scripts/build.mjs", "scripts/meta-pixel.mjs", "privacy.html", "wrangler.jsonc"]) {
    assert.doesNotMatch(read(file), /EAA[A-Za-z0-9]{20,}/, file);
  }
  assert.match(renderPrivacyLink(), /href="\/privacy"/);
});

test("an accepted lead sends one server Lead with the submission id and no personal details", async () => {
  const { binding } = createD1();
  await network(async ({ telegram, metaCalls }) => {
    const lead = realLead({ submission_id: "meta-lead-0000000001" });
    const response = await postLead(env(binding), lead, { headers: { Cookie: `_fbp=${fbp}; _fbc=${fbc}; other=1` } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, ref: "meta-lead-0000000001" });
    assert.equal(telegram.length, 1, "Telegram still gets the lead");
    assert.equal(metaCalls.length, 1);
    const { url, body } = metaCalls[0];
    assert.equal(url, META_URL);
    assert.doesNotMatch(url, /access_token|EAA/);
    assert.equal(body.access_token, TOKEN);
    assert.equal(body.test_event_code, undefined);
    assert.equal(body.data.length, 1);
    const [event] = body.data;
    assert.equal(event.event_name, "Lead");
    assert.equal(event.event_id, "meta-lead-0000000001");
    assert.equal(event.action_source, "website");
    assert.equal(event.event_source_url, "https://apexgroupwa.com/get-estimate");
    assert.ok(Math.abs(event.event_time - Date.now() / 1000) < 60);
    assert.deepEqual(event.user_data, { client_ip_address: event.user_data.client_ip_address, client_user_agent: "Mozilla/5.0 (iPhone) Test", fbp, fbc });
    assert.match(event.user_data.client_ip_address, /^198\.51\.100\./);
    assert.equal(event.custom_data, undefined);
    const sent = JSON.stringify(body);
    for (const secret of ["Maria", "Lopez", "5550123", "maria@example.com", "Pine", "98387", "Spanaway", "Heat pump repair", "cold air", "utm_source", "gclid"]) {
      assert.ok(!sent.includes(secret), `${secret} must not reach Meta`);
    }
  });
});

test("fbp and fbc are sent only when Meta's cookies exist and look right", async () => {
  const { binding } = createD1();
  await network(async ({ metaCalls }) => {
    await postLead(env(binding), realLead());
    await postLead(env(binding), realLead(), { headers: { Cookie: "_fbp=fake; _fbc=fb.1.x.y" } });
    for (const call of metaCalls) {
      assert.equal(call.body.data[0].user_data.fbp, undefined);
      assert.equal(call.body.data[0].user_data.fbc, undefined);
    }
    assert.equal(metaCalls.length, 2);
  });
});

test("a resubmitted form, a held lead or a refused lead sends no Meta Lead", async () => {
  const { binding } = createD1();
  await network(async ({ metaCalls, telegram }) => {
    const lead = realLead({ submission_id: "meta-lead-0000000002" });
    await postLead(env(binding), lead);
    await postLead(env(binding), lead);
    assert.equal(metaCalls.length, 1, "same submission id: one Lead");

    const held = await postLead(env(binding), realLead({ turnstile_token: "bad-token", verification_attempt: 2 }));
    assert.equal(held.status, 202);
    const honeypot = await postLead(env(binding), realLead({ company: "Acme SEO LLC" }));
    assert.equal((await honeypot.json()).ok, false);
    const refused = await postLead(env(binding), realLead({ turnstile_token: "" }));
    assert.equal(refused.status, 403);
    const invalid = await postLead(env(binding), realLead({ phone: "123" }));
    assert.equal(invalid.status, 400);
    assert.equal(metaCalls.length, 1);
    assert.equal(telegram.length, 1);
  });
});

test("a yard-sign request (HVAC lead from the QR code page) is a Lead too", async () => {
  const { binding } = createD1();
  await network(async ({ metaCalls, telegram }) => {
    const response = await postLead(env(binding), { lead_source: "yard_sign_picker", category: "mini_split", task: "install_replace", name: "Yard Test", zip: "98387", area: "WA 98387", preferred_contact_method: "phone", phone: "+12535550123", email: "", company: "", form_elapsed_ms: 40000, verification_attempt: 1, turnstile_token: "good-token", submission_id: "meta-yard-0000000001" }, { headers: { referer: "https://apexgroupwa.com/yard?utm_source=yard_sign" } });
    assert.equal(response.status, 200);
    assert.equal(telegram.length, 1);
    assert.equal(metaCalls.length, 1);
    assert.equal(metaCalls[0].body.data[0].event_id, "meta-yard-0000000001");
    assert.equal(metaCalls[0].body.data[0].event_source_url, "https://apexgroupwa.com/yard");
  });
});

test("Global Privacy Control or the opt-out cookie stops the server Lead, not the lead itself", async () => {
  const { binding } = createD1();
  await network(async ({ metaCalls, telegram }) => {
    assert.equal((await postLead(env(binding), realLead(), { headers: { "Sec-GPC": "1" } })).status, 200);
    assert.equal((await postLead(env(binding), realLead(), { headers: { Cookie: `_fbp=${fbp}; apex_ads_optout=1` } })).status, 200);
    assert.equal(telegram.length, 2);
    assert.equal(metaCalls.length, 0);
  });
});

test("Meta errors never block a lead; one retry keeps the same event_id; the token is never logged", async () => {
  const { binding } = createD1();
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args.map(String).join(" "));
  try {
    await network(async ({ metaCalls, telegram }) => {
      const response = await postLead(env(binding), realLead({ submission_id: "meta-lead-0000000003" }));
      assert.equal(response.status, 200);
      assert.equal(telegram.length, 1);
      assert.equal(metaCalls.length, 2);
      assert.deepEqual(metaCalls.map((call) => call.body.data[0].event_id), ["meta-lead-0000000003", "meta-lead-0000000003"]);
    }, () => new Response(JSON.stringify({ error: { code: 2, message: "Service temporarily unavailable" } }), { status: 503 }));

    await network(async ({ metaCalls }) => {
      assert.equal((await postLead(env(binding), realLead())).status, 200);
      assert.equal(metaCalls.length, 1, "a 400 from Meta is not retried");
    }, () => new Response(JSON.stringify({ error: { code: 190, message: "Invalid OAuth access token" } }), { status: 400 }));

    await network(async ({ metaCalls }) => {
      assert.equal((await postLead(env(binding), realLead())).status, 200);
      assert.equal(metaCalls.length, 2);
    }, () => { throw new TypeError("fetch failed"); });
  } finally {
    console.error = originalError;
  }
  assert.ok(logs.some((line) => /Meta CAPI: HTTP 503/.test(line)));
  assert.ok(logs.every((line) => !line.includes(TOKEN)));
});

test("a request that hangs is cut off by the timeout", async () => {
  const hanging = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await sendMetaEvents({ META_PIXEL_ID, META_CAPI_ACCESS_TOKEN: TOKEN }, [{ event_name: "Lead", event_id: "x".repeat(10) }], { fetchImpl: hanging, timeoutMs: 20, retryDelayMs: 1 });
    assert.equal(result.ok, false);
  } finally {
    console.error = originalError;
  }
});

test("no token, or a local worker without a test code, sends nothing; a test code marks test events", async () => {
  const { binding } = createD1();
  await network(async ({ metaCalls }) => {
    await postLead(env(binding, { META_CAPI_ACCESS_TOKEN: "" }), realLead());
    await postLead(env(binding), realLead(), { host: "https://apexservice.example.workers.dev" });
    assert.equal(metaCalls.length, 0);
    await postLead(env(binding, { META_TEST_EVENT_CODE: "TEST12345" }), realLead(), { host: "https://apexservice.example.workers.dev" });
    assert.equal(metaCalls.length, 1);
    assert.equal(metaCalls[0].body.test_event_code, "TEST12345");
  });
});

const postEvent = async (environment, body, { headers = {}, host = "https://apexgroupwa.com" } = {}) => {
  const context = ctx();
  const response = await worker.fetch(new Request(`${host}/api/meta-event`, {
    method: "POST",
    headers: { "content-type": "application/json", Origin: host, "CF-Connecting-IP": "203.0.113.9", "User-Agent": "UA", ...headers },
    body: JSON.stringify(body)
  }), environment, context);
  await context.done();
  return response;
};

test("the browser endpoint takes ViewContent and Contact only, with server-side content data", async () => {
  await network(async ({ metaCalls }) => {
    const e = env(null);
    let response = await postEvent(e, { event_name: "ViewContent", event_id: "viewcontent_abc12345", event_source_url: "https://apexgroupwa.com/instant-estimate/heat-pump?utm_source=fb", content_name: "Fake" }, { headers: { Cookie: `_fbp=${fbp}` } });
    assert.equal(response.status, 202);
    response = await postEvent(e, { event_name: "Contact", event_id: "contact_abc12345", event_source_url: "https://apexgroupwa.com/", contact_method: "phone" });
    assert.equal(response.status, 202);
    assert.equal(metaCalls.length, 2);
    const [view, contact] = metaCalls.map((call) => call.body.data[0]);
    assert.deepEqual(view.custom_data, { content_name: "Heat Pump Installation", content_category: "price_calculator" });
    assert.equal(view.event_source_url, "https://apexgroupwa.com/instant-estimate/heat-pump");
    assert.equal(view.event_id, "viewcontent_abc12345");
    assert.equal(view.user_data.fbp, fbp);
    assert.deepEqual(contact.custom_data, { contact_method: "phone" });

    for (const [body, status] of [
      [{ event_name: "Lead", event_id: "lead_abc12345", event_source_url: "https://apexgroupwa.com/thank-you" }, 400],
      [{ event_name: "Purchase", event_id: "abc12345678", event_source_url: "https://apexgroupwa.com/" }, 400],
      [{ event_name: "ViewContent", event_id: "viewcontent_abc12345", event_source_url: "https://apexgroupwa.com/get-estimate" }, 400],
      [{ event_name: "Contact", event_id: "bad id!", event_source_url: "https://apexgroupwa.com/" }, 400],
      [{ event_name: "Contact", event_id: "contact_abc12345", event_source_url: "https://evil.example/" }, 400]
    ]) {
      assert.equal((await postEvent(e, body)).status, status, JSON.stringify(body));
    }
    assert.equal((await postEvent(e, { event_name: "Contact", event_id: "contact_abc12345", event_source_url: "https://apexgroupwa.com/" }, { headers: { Origin: "https://evil.example" } })).status, 403);
    assert.equal((await postEvent(e, { event_name: "Contact", event_id: "contact_abc12345", event_source_url: "https://apexgroupwa.com/" }, { headers: { "Sec-GPC": "1" } })).status, 204);
    assert.equal((await postEvent(e, { event_name: "Contact", event_id: "contact_abc12345", event_source_url: "https://apexservice.example.workers.dev/" }, { host: "https://apexservice.example.workers.dev" })).status, 204);
    assert.equal(metaCalls.length, 2);
  });
});

test("the site script sends Lead only on the thank-you page, with the submission id, once per tab", () => {
  const script = read("script.js");
  assert.doesNotMatch(script, /apexMeta\.track\("Lead"/);
  assert.equal((script.match(/window\.fbq\("track", "Lead"/g) || []).length, 1);
  assert.match(script, /window\.fbq\("track", "Lead", \{\}, \{ eventID: submissionId \}\)/);
  assert.match(script, /getItem\(metaLeadSentKey\) === submissionId\) return/);
  assert.match(script, /window\.apexMeta\.leadConfirmed\(window\.sessionStorage\.getItem\(googleAdsLeadPendingKey\)\)/);
  assert.equal((script.match(/a\[href\^="tel:"\], a\[href\^="mailto:"\], a\[href\^="sms:"\]/g) || []).length, 1, "one Contact listener");
  // The thank-you Lead reads the marker before the Google Ads block removes it.
  assert.ok(script.indexOf("window.apexMeta.leadConfirmed(") < script.indexOf("window.sessionStorage.removeItem(googleAdsLeadPendingKey)"));
  assert.doesNotMatch(read("instant-estimate.js"), /fbq|apexMeta/, "calculators reach Lead through the thank-you page");
  // The yard-sign page confirms in place: the pixel Lead comes after the server's { ok: true } only.
  const yard = read("yard.js");
  assert.equal((yard.match(/apexMeta/g) || []).length, 1);
  assert.ok(yard.indexOf("apexMeta?.leadConfirmed(payload.submission_id)") > yard.indexOf('result?.ok !== true'));
});
