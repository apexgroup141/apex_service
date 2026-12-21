import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "../worker.js";
import { APEX_OFFERS, FURNACE_OFFER_ENDS_AT, apexOfferCopy, applyApexOffer, furnaceOfferActive, hideExpiredOffers, resolveApexOffer } from "../furnace-offers.js";
import { leadSummaryLines, sanitizeAttribution } from "../lead-delivery.js";
import { renderMobileCtaBar, renderSiteHeader } from "../scripts/site-navigation.mjs";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const furnacePage = read("services/furnaces.html");
const env = {
  ASSETS: {
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/services/furnaces") return new Response(furnacePage, { headers: { "Content-Type": "text/html" } });
      if (path === "/get-estimate") return new Response(read("get-estimate.html"), { headers: { "Content-Type": "text/html" } });
      return new Response("Not found", { status: 404 });
    }
  }
};
const load = async (pathAndQuery) => {
  const response = await worker.fetch(new Request(`https://apexgroupwa.com${pathAndQuery}`), env);
  return { response, html: await response.text() };
};
const h1s = (html) => [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((match) => match[1]);
const sub = (html) => html.match(/<p data-lpv="sub">([\s\S]*?)<\/p>/)?.[1];
const cta = (html) => html.match(/<a ([^>]*)data-lpv="cta"[^>]*>([\s\S]*?)<\/a>/);
const hero = (html) => html.match(/<section class="[^"]*hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
const meta = "&utm_source=meta&utm_medium=paid_social&utm_campaign=apex_furnace_winter_2026";
const winter = new Date("2026-12-19T20:00:00Z");
const lastMinute = new Date("2027-02-01T07:59:59Z"); // January 31, 2027, 23:59:59 Pacific
const afterOffer = new Date("2027-02-01T08:00:00Z"); // February 1, 2027, 00:00 Pacific

test("the offer ends at midnight Pacific between January 31 and February 1, 2027", () => {
  assert.equal(FURNACE_OFFER_ENDS_AT, Date.parse("2027-02-01T08:00:00Z"));
  assert.equal(furnaceOfferActive(lastMinute), true);
  assert.equal(furnaceOfferActive(afterOffer), false);
});

test("the efficient ad (variant B) opens on $3,500 installed with the free ecobee, not the $2,500 page", async () => {
  const { response, html } = await load(`/services/furnaces?apex_offer=efficient${meta}&utm_content=efficient_v1`);
  assert.deepEqual(h1s(html), ["96% Gas Furnace From $3,500 Installed"]);
  assert.equal(sub(html), "Free ecobee smart thermostat • Permit included");
  const [, attrs, label] = cta(html);
  assert.equal(label, "Get My 96% Furnace Estimate");
  assert.match(attrs, /href="\/get-estimate#service=Furnace%20replacement&amp;furnace=96&amp;apex_offer=efficient"/);
  assert.match(html, /<html lang="en" data-apex-offer="efficient">/);
  assert.doesNotMatch(h1s(html)[0], /2,500/);
  // Never cached for other visitors, and always revalidated, so another variant never stands in for it.
  assert.equal(response.headers.get("Cache-Control"), "private, no-cache");
  assert.match(html, /<link rel="canonical" href="https:\/\/apexgroupwa\.com\/services\/furnaces" \/>/);
});

test("each of the four ad links gets one H1, its own line and its own main action", async () => {
  const expected = {
    standard: ["Gas Furnace Replacement From $2,500 Installed", "80% AFUE • Up to 90,000 BTU • Permit included", "Get My Free Estimate", "furnace=80&amp;apex_offer=standard"],
    efficient: ["96% Gas Furnace From $3,500 Installed", "Free ecobee smart thermostat • Permit included", "Get My 96% Furnace Estimate", "furnace=96&amp;apex_offer=efficient"],
    urgent: ["No Heat? Get Your Furnace Replaced Within 24 Hours", "Fast gas furnace replacement within 24 hours of your request for standard like-for-like installations.", "Call (253) 282-1126", "tel:+12532821126"],
    compare: ["Already Have a Furnace Quote?", "Send us your estimate and get a written comparison from Apex.", "Compare My Quote", "offer=second-opinion&amp;apex_offer=compare"]
  };
  for (const id of APEX_OFFERS) {
    const { html } = await load(`/services/furnaces?apex_offer=${id}${meta}&utm_content=${id}_v1`);
    const [h1, line, action, href] = expected[id];
    assert.deepEqual(h1s(html), [h1], id);
    assert.equal(sub(html), line, id);
    assert.equal(cta(html)[2], action, id);
    assert.ok(cta(html)[1].includes(href), id);
    assert.equal((html.match(/data-lpv="cta"/g) || []).length, 1, id);
    assert.doesNotMatch(hero(html), /furnace-hero-quiz/, `${id}: the variant buttons replace the generic choice`);
  }
});

test("standard shows the like-for-like line by the price; urgent shows the number and a free estimate; compare separates reply time from install time", async () => {
  const standard = hero((await load("/services/furnaces?apex_offer=standard")).html);
  assert.match(standard, /<p class="furnace-hero-note">Like-for-like replacement using your existing ductwork, venting and gas line\.<\/p>/);
  const urgent = hero((await load("/services/furnaces?apex_offer=urgent")).html);
  assert.match(urgent, /<a class="button primary furnace-hero-urgent" href="tel:\+12532821126" data-lpv="cta"[^>]*>Call \(253\) 282-1126<\/a>/);
  assert.match(urgent, /href="\/get-estimate#service=Furnace%20replacement&amp;urgent=no-heat&amp;offer=no-heat-furnace&amp;apex_offer=urgent"[^>]*>Get a Free Estimate<\/a>/);
  const compare = hero((await load("/services/furnaces?apex_offer=compare")).html);
  assert.match(compare, /We reply with our written comparison\. Installation timing is set after you approve an estimate\./);
});

test("no parameter, an unknown, empty or malformed value give the regular page; extra ad tags change nothing", async () => {
  const plain = await load("/services/furnaces");
  assert.equal(plain.response.headers.get("Cache-Control"), "public, max-age=300, stale-while-revalidate=3600");
  assert.deepEqual(h1s(plain.html), ["Furnace Installation &amp; Replacement in Puget Sound"]);
  assert.match(hero(plain.html), />No Heat\? Call Now<\/a>/);
  assert.match(hero(plain.html), />Get a Free Estimate<\/a>/);
  for (const query of ["?apex_offer=", "?apex_offer=premium", "?apex_offer=<b>x</b>", "?apex_offer=standard%20efficient", "?utm_source=meta&fbclid=abc123"]) {
    assert.equal((await load(`/services/furnaces${query}`)).html, plain.html, query);
  }
  const tagged = await load(`/services/furnaces?apex_offer=standard${meta}&utm_content=standard_v1&fbclid=IwAR123&utm_id=1`);
  assert.equal(tagged.html, (await load("/services/furnaces?apex_offer=standard")).html);
  assert.equal((await load("/services/furnaces?apex_offer=EFFICIENT")).html, (await load("/services/furnaces?apex_offer=efficient")).html);
});

test("switching ads B → A and A → B never carries the previous variant", async () => {
  const b1 = (await load("/services/furnaces?apex_offer=efficient")).html;
  const a = (await load("/services/furnaces?apex_offer=standard")).html;
  const b2 = (await load("/services/furnaces?apex_offer=efficient")).html;
  assert.equal(b1, b2);
  assert.doesNotMatch(h1s(a)[0], /96%/);
  assert.doesNotMatch(h1s(b2)[0], /2,500/);
});

test("Google Ads lpv variants keep working, and a Meta variant wins when both are present", async () => {
  const lpv = await load("/services/furnaces?lpv=fn-replace");
  assert.deepEqual(h1s(lpv.html), ["Furnace Replacement in Puget Sound"]);
  assert.equal(lpv.response.headers.get("Cache-Control"), "private, max-age=300");
  const both = await load("/services/furnaces?lpv=fn-replace&apex_offer=efficient");
  assert.deepEqual(h1s(both.html), ["96% Gas Furnace From $3,500 Installed"]);
});

test("in a variant every generic estimate button keeps the variant's choice; the 80% and 96% cards keep their own", () => {
  const variant = resolveApexOffer(new URL("https://apexgroupwa.com/services/furnaces?apex_offer=efficient"), winter);
  const page = `<html lang="en">${renderSiteHeader("/services/furnaces").replaceAll("?", "#")}${furnacePage.replaceAll("/get-estimate?", "/get-estimate#")}${renderMobileCtaBar("/services/furnaces")}</html>`;
  const html = applyApexOffer(page, variant);
  assert.match(html, /class="estimate-cta" href="\/get-estimate#service=Furnace%20replacement&amp;furnace=96&amp;apex_offer=efficient"/);
  assert.match(html, /class="mobile-cta-estimate" href="\/get-estimate#service=Furnace%20replacement&amp;furnace=96&amp;apex_offer=efficient"/);
  assert.doesNotMatch(html, /href="\/get-estimate(#service=Furnace%20(replacement|service))?"/);
  assert.match(html, /furnace=80" data-furnace-choice-link="80"/);
  assert.match(html, /furnace=96" data-furnace-choice-link="96"/);
  // The urgent variant sends generic buttons to the urgent form.
  const urgent = applyApexOffer(page, resolveApexOffer(new URL("https://apexgroupwa.com/services/furnaces?apex_offer=urgent"), winter));
  assert.match(urgent, /class="mobile-cta-estimate" href="\/get-estimate#service=Furnace%20replacement&amp;urgent=no-heat&amp;offer=no-heat-furnace&amp;apex_offer=urgent"/);
});

test("the furnace page header and mobile bar open the furnace form; other pages keep the plain form", () => {
  assert.match(renderMobileCtaBar("/services/furnaces"), /class="mobile-cta-estimate" href="\/get-estimate#service=Furnace%20replacement"/);
  assert.match(renderSiteHeader("/services/furnaces"), /class="estimate-cta" href="\/get-estimate#service=Furnace%20replacement"/);
  assert.match(renderMobileCtaBar("/services/heat-pumps"), /class="mobile-cta-estimate" href="\/get-estimate"/);
});

test("after January 31, 2027 every variant works without the offer price, the ecobee or the permit promise", () => {
  for (const id of APEX_OFFERS) {
    const before = apexOfferCopy(id, lastMinute);
    const after = apexOfferCopy(id, afterOffer);
    const text = `${after.h1} ${after.sub} ${after.note} ${after.cta}`;
    assert.doesNotMatch(text, /\$2,500|\$3,500|ecobee|Permit included|90,000 BTU/i, id);
    assert.ok(after.h1 && after.cta && after.href, id);
    if (id === "standard") assert.match(before.h1, /\$2,500/);
    if (id === "efficient") assert.match(before.sub, /ecobee/);
  }
  const hidden = hideExpiredOffers(furnacePage, afterOffer);
  for (const tag of hidden.match(/<[a-z]+\b[^>]*data-offer-ends="2027-02-01"[^>]*>/g)) assert.match(tag, / hidden>$/, tag);
  assert.equal(hideExpiredOffers(furnacePage, lastMinute), furnacePage);
});

test("the worker hides the expired winter blocks on the furnace page and on the form", async () => {
  const realNow = Date.now;
  Date.now = () => afterOffer.getTime();
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [afterOffer.getTime()])); }
    static now() { return afterOffer.getTime(); }
  };
  try {
    const page = (await load("/services/furnaces?apex_offer=standard")).html;
    assert.deepEqual(h1s(page), ["Gas Furnace Replacement in Puget Sound"]);
    assert.match(page, /data-price-key="furnace.standard">From \$3,500</);
    assert.ok(!/<[a-z]+\b[^>]*data-offer-ends="2027-02-01"(?![^>]* hidden)[^>]*>/.test(page));
    const form = (await load("/get-estimate")).html;
    assert.match(form, /<span data-offer-ends="2027-02-01" hidden> · free ecobee smart thermostat<\/span>/);
    assert.match(form, /data-price-key="furnace.premium">From \$4,500</);
  } finally {
    globalThis.Date = RealDate;
    Date.now = realNow;
  }
});

test("the form keeps the chosen furnace, the urgent state and the compare request", () => {
  const form = read("get-estimate.html");
  const script = read("script.js");
  for (const value of ["80", "96", "unsure"]) assert.match(form, new RegExp(`<input type="radio" name="furnace_type" value="${value}" />`));
  // All fields show as before: last name required, email, street and city optional, nothing folded.
  assert.match(form, /<label>Last name <span aria-hidden="true">\*<\/span><input name="last_name" autocomplete="family-name" required \/><\/label>/);
  for (const name of ["email", "address", "city"]) assert.match(form, new RegExp(`<label>[A-Za-z ]+ <span class="optional-label">Optional<\\/span><input name="${name}"`));
  assert.doesNotMatch(form + script, /data-extra-toggle|data-extra-fields|data-service-summary|data-last-optional|lastName\.required/);
  assert.match(form, /We'll send you our written quote within 24 hours\. That is our reply time, not an installation date\./);
  assert.match(form, /You can also send the form without a file\./);
  assert.match(script, /title = "Get Your Free Furnace Replacement Estimate";/);
  assert.match(script, /if \(isFurnace\) title = "No Heat\? Get Your Furnace Replaced Within 24 Hours";/);
  assert.match(script, /title = "Request HVAC Service";\n\s+note = "\$50 diagnostic visit\. We credit it toward your repair when Apex does the work\.";\n\s+submit = "Request Service";/);
  assert.match(script, /if \(linkedApexOffer === "compare"\) openQuoteUpload\(\);/);
  assert.match(script, /notesField\.value = notesField\.value\.replace\(urgentNote, ""\)/);
  assert.match(script, /if \(payload\.service !== "Furnace service" \|\| !furnaceChoices\.includes\(payload\.furnace_type\)\) delete payload\.furnace_type;/);
  // The hash written by the form wins over the link, so a reload keeps the visitor's change.
  assert.match(script, /new URLSearchParams\(\(window\.location\.hash \|\| ""\)\.slice\(1\)\)\.forEach\(\(value, key\) => \{\n\s+params\.set\(key, value\);/);
  assert.doesNotMatch(form + script, /free diagnostic/i);
});

test("visitors see no callback offer and no supplier stock condition; they call or ask for a free estimate", async () => {
  const pages = [
    read("services/furnaces.html"),
    read("get-estimate.html"),
    read("script.js"),
    read("furnace-offers.js"),
    ...(await Promise.all(APEX_OFFERS.map(async (id) => (await load(`/services/furnaces?apex_offer=${id}`)).html)))
  ].join("\n");
  assert.doesNotMatch(pages, /Request an Urgent Callback|Request My Callback|We call urgent requests back first/);
  assert.doesNotMatch(pages, /in stock|supplier has|at our supplier/i);
  const form = read("get-estimate.html");
  assert.match(form, /data-urgent-call hidden><a class="button primary" href="tel:\+12532821126">Call \(253\) 282-1126<\/a><\/p>/);
  assert.match(form, /<span><strong>Urgent: no heat right now<\/strong><\/span>/);
});

test("apex_offer is kept with the ad's tags only and from the approved list", () => {
  const now = Date.now();
  const at = new Date(now - 60_000).toISOString();
  const kept = sanitizeAttribution({ utm_source: "meta", utm_medium: "paid_social", utm_campaign: "apex_furnace_winter_2026", utm_content: "standard_v1", utm_term: "furnace", apex_offer: "standard", attributed_at: at }, now);
  assert.equal(kept.apex_offer, "standard");
  assert.equal(kept.utm_term, "furnace");
  assert.equal(sanitizeAttribution({ utm_source: "meta", apex_offer: "<script>", attributed_at: at }, now).apex_offer, null);
  const script = read("script.js");
  assert.match(script, /if \(!Object\.keys\(found\)\.length\) return null;\n\s+const apexOffer/);
});

const createD1 = () => {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0002_leads_and_call_clicks.sql", "0003_add_email_to_leads.sql", "0005_lead_delivery_and_attribution.sql"]) {
    db.exec(fs.readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"));
  }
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

const captureFetch = () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
};

// Synthetic test data only (555 number, example.com); nothing reaches Telegram or Meta.
const syntheticLead = (extra = {}) => ({
  name: "Synthetic Test",
  phone: "+12535550123",
  area: "WA 98402",
  service: "Furnace service",
  message: "",
  submission_id: `furnace-test-${Math.random().toString(36).slice(2, 14)}`,
  attribution: {
    utm_source: "meta",
    utm_medium: "paid_social",
    utm_campaign: "apex_furnace_winter_2026",
    utm_content: "standard_v1",
    apex_offer: "standard",
    attributed_at: new Date(Date.now() - 60_000).toISOString()
  },
  ...extra
});

const postLead = (env, body, headers = {}) => worker.fetch(new Request("https://apexgroupwa.com/api/lead", {
  method: "POST",
  headers: { "content-type": "application/json", referer: "https://apexgroupwa.com/get-estimate", "CF-Connecting-IP": "198.51.100.40", ...headers },
  body: JSON.stringify(body)
}), env);

test("standard ad → 96% → urgent: the owner sees the ad, the 96% choice and the urgency", async () => {
  const { db, binding } = createD1();
  const net = captureFetch();
  try {
    const response = await postLead({ DB: binding, TELEGRAM_BOT_TOKEN: "local-test-token", TELEGRAM_CHAT_ID: "local-test-chat" }, syntheticLead({ furnace_type: "96", urgent: "yes" }));
    assert.equal(response.status, 200);
    const text = net.calls[0].body.text;
    assert.match(text, /^🔴 <b>URGENT: NO HEAT, CALL BACK NOW<\/b>\n<b>New Apex HVAC request<\/b>\n<b>Furnace replacement • 96% AFUE<\/b>\n<b>Source: Meta \/ paid_social<\/b>\n<b>Campaign: apex_furnace_winter_2026<\/b>\n<b>Ad: standard_v1<\/b>\n<b>Ad page version: standard<\/b>\n<b>Quote attached: No<\/b>\n\n/);
    assert.equal((text.match(/Source:/g) || []).length, 1, "the source is shown once");
    const row = db.prepare("SELECT message, utm_source, utm_campaign FROM leads").get();
    assert.equal(row.message, "URGENT: no heat right now. [Furnace replacement • 96% AFUE | Source: Meta / paid_social | Campaign: apex_furnace_winter_2026 | Ad: standard_v1 | Ad page version: standard | Quote attached: No]");
    assert.equal(row.utm_campaign, "apex_furnace_winter_2026");
  } finally {
    net.restore();
  }
});

test("after the urgent box is unticked the lead has no urgent mark", async () => {
  const { db, binding } = createD1();
  const net = captureFetch();
  try {
    await postLead({ DB: binding, TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c" }, syntheticLead({ furnace_type: "96" }));
    assert.doesNotMatch(net.calls[0].body.text, /URGENT/);
    assert.doesNotMatch(db.prepare("SELECT message FROM leads").get().message, /URGENT/);
  } finally {
    net.restore();
  }
});

test("a compare request says whether a quote is attached; the furnace choice is ignored for other services", async () => {
  const { db, binding } = createD1();
  const net = captureFetch();
  try {
    await postLead({ DB: binding, TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c" }, syntheticLead({ quote_compare: "yes", quote_files_count: 2, attribution: { ...syntheticLead().attribution, utm_content: "compare_v1", apex_offer: "compare" } }));
    assert.match(net.calls[0].body.text, /<b>Quote attached: Yes \(2 files\)<\/b>\n<b>Asked to compare another company's quote: Yes<\/b>/);
    await postLead({ DB: binding, TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c" }, syntheticLead({ service: "Heat pump installation", furnace_type: "96", attribution: undefined }));
    assert.doesNotMatch(net.calls[1].body.text, /AFUE|Furnace/);
    assert.equal(db.prepare("SELECT message FROM leads WHERE service = 'Heat pump installation'").get().message, "");
  } finally {
    net.restore();
  }
});

test("the summary carries no personal data and nothing from it goes to Meta", async () => {
  const lines = leadSummaryLines({ service: "Furnace service", furnaceType: "96", urgent: true, quoteFiles: 1, attribution: syntheticLead().attribution, name: "Synthetic Test", phone: "+12535550123", area: "WA 98402" });
  assert.deepEqual(lines, ["URGENT • NO HEAT", "Furnace replacement • 96% AFUE", "Source: Meta / paid_social", "Campaign: apex_furnace_winter_2026", "Ad: standard_v1", "Ad page version: standard", "Quote attached: Yes (1 file)"]);
  assert.doesNotMatch(lines.join(" "), /Synthetic|555|98402/);

  const { binding } = createD1();
  const net = captureFetch();
  try {
    const metaEnv = { DB: binding, TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c", META_PIXEL_ID: "1120638784269299", META_CAPI_ACCESS_TOKEN: "local-test-token" };
    const ctx = { pending: [], waitUntil(promise) { this.pending.push(promise); } };
    const lead = syntheticLead({ furnace_type: "96", urgent: "yes" });
    await worker.fetch(new Request("https://apexgroupwa.com/api/lead", { method: "POST", headers: { "content-type": "application/json", referer: "https://apexgroupwa.com/get-estimate", "CF-Connecting-IP": "198.51.100.41" }, body: JSON.stringify(lead) }), metaEnv, ctx);
    await Promise.all(ctx.pending);
    const metaCalls = net.calls.filter((call) => call.url.includes("graph.facebook.com"));
    assert.equal(metaCalls.length, 1);
    const [event] = metaCalls[0].body.data;
    assert.equal(event.event_name, "Lead");
    assert.equal(event.event_id, lead.submission_id);
    assert.doesNotMatch(JSON.stringify(event), /AFUE|96|urgent|standard_v1|98402|555|Synthetic|zip/i);

    // A double click or a retry of the same submission: no second lead, no second Meta Lead.
    await worker.fetch(new Request("https://apexgroupwa.com/api/lead", { method: "POST", headers: { "content-type": "application/json", "CF-Connecting-IP": "198.51.100.41" }, body: JSON.stringify(lead) }), metaEnv, ctx);
    await Promise.all(ctx.pending);
    assert.equal(net.calls.filter((call) => call.url.includes("graph.facebook.com")).length, 1);

    // Global Privacy Control: the lead is accepted, Meta hears nothing.
    const gpcLead = syntheticLead();
    const response = await worker.fetch(new Request("https://apexgroupwa.com/api/lead", { method: "POST", headers: { "content-type": "application/json", "Sec-GPC": "1", "CF-Connecting-IP": "198.51.100.42" }, body: JSON.stringify(gpcLead) }), metaEnv, ctx);
    await Promise.all(ctx.pending);
    assert.equal(response.status, 200);
    assert.equal(net.calls.filter((call) => call.url.includes("graph.facebook.com")).length, 1);
  } finally {
    net.restore();
  }
});

test("the home page Furnaces card links to the winter price and hides it after the offer", () => {
  const home = read("index.html");
  const card = home.match(/<article class="home-service-card"><h3>Furnaces<\/h3>[\s\S]*?<\/article>/)[0];
  assert.match(card, /<a class="home-furnace-offer" href="\/services\/furnaces" data-offer-ends="2027-02-01">Gas Furnace Replacement From <span data-price-key="furnace.standard" data-price-format="amount">\$2,500<\/span> Installed<\/a>/);
});
