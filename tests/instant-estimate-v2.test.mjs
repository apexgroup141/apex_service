import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { FINANCING_CONFIG, calculateMonthlyPayment, monthlyPaymentRange, parsePriceRange } from "../financing.js";
import { createCalculatorTracker, estimateOptions, estimateSummary, getPriceRanges, HEAT_PUMP_PRICES, priceBounds } from "../instant-estimate.js";
import worker from "../worker.js";

const page = (name) => readFileSync(new URL(`../instant-estimate/${name}.html`, import.meta.url), "utf8");

test("monthly payment: $10,000 at 8.94% for 84 months is about $161 (Acorn's own example)", () => {
  assert.equal(calculateMonthlyPayment(10000, 8.94, 84), 161);
  assert.equal(calculateMonthlyPayment(10000, FINANCING_CONFIG.illustrativeAPR, FINANCING_CONFIG.defaultTermMonths), 161);
});

test("monthly payment rounds up to the next dollar", () => {
  // 10,000 / 36 = 277.78 → 278
  assert.equal(calculateMonthlyPayment(10000, 0, 36), 278);
  assert.equal(calculateMonthlyPayment(8400, 0, 84), 100);
});

test("monthly payment at a zero rate is principal / months", () => {
  assert.equal(calculateMonthlyPayment(6000, 0, 60), 100);
});

test("monthly payment rejects bad input", () => {
  for (const [principal, apr, months] of [["10000", 8.94, 84], [NaN, 8.94, 84], [-1, 8.94, 84], [10000, -1, 84], [10000, "8.94", 84], [10000, 8.94, 0], [10000, 8.94, -12], [10000, 8.94, 12.5], [10000, 8.94, "84"], [Infinity, 8.94, 84]]) {
    assert.throws(() => calculateMonthlyPayment(principal, apr, months), RangeError, `${principal} ${apr} ${months}`);
  }
});

test("shared financing config matches the confirmed Acorn terms and the existing partner link", () => {
  assert.equal(FINANCING_CONFIG.provider, "Acorn Finance");
  assert.equal(FINANCING_CONFIG.illustrativeAPR, 8.94);
  assert.equal(FINANCING_CONFIG.defaultTermMonths, 84);
  assert.deepEqual([...FINANCING_CONFIG.availableTermsMonths], [36, 60, 84]);
  assert.equal(FINANCING_CONFIG.downPayment, 0);
  assert.equal(FINANCING_CONFIG.originationFee, 0);
  assert.equal(FINANCING_CONFIG.termsVerifiedDate, "2026-12-12");
  assert.equal(FINANCING_CONFIG.showMonthlyPayments, true);
  assert.equal("aprRange" in FINANCING_CONFIG || "termRange" in FINANCING_CONFIG, false, "no lender-wide APR range or maximum term");
  assert.equal(FINANCING_CONFIG.financingUrl, "https://www.acornfinance.com/pre-qualify/?d=UK5SN&utm_medium=web_pre_qual_banner");
});

test("price ranges parse to both ends, open ranges get a From payment", () => {
  assert.deepEqual(parsePriceRange("$5,000–$6,000"), { min: 5000, max: 6000 });
  assert.deepEqual(parsePriceRange("$7,000+"), { min: 7000, max: null });
  assert.deepEqual(parsePriceRange("From $11,000"), { min: 11000, max: null });
  assert.equal(parsePriceRange("Zone count to be determined"), null);
  assert.equal(monthlyPaymentRange("$7,500–$13,000", 84).label, "$121–$209/mo");
  assert.equal(monthlyPaymentRange("From $11,000", 84).label, "From $177/mo");
  assert.equal(monthlyPaymentRange("$5,000–$6,000", 36).label, "$159–$191/mo");
});

test("v2 shows exactly the old prices for the same answers", () => {
  for (const zones of ["1", "2", "3", "4_plus"]) {
    const options = estimateOptions("mini_split", { zones });
    assert.deepEqual(Object.fromEntries(options.map((option) => [option.id, option.range])), getPriceRanges(zones), zones);
  }
  assert.deepEqual(estimateOptions("mini_split", { zones: "not_sure" }).map((option) => option.range), ["From $4,000"]);
  for (const tier of ["essential", "comfort", "premium", "not_sure"]) {
    const options = estimateOptions("heat_pump", { selected_tier: tier });
    assert.deepEqual(Object.fromEntries(options.map((option) => [option.id, option.range])), HEAT_PUMP_PRICES, tier);
  }
});

test("price bounds use the chosen option, or all options shown", () => {
  const heatPump = estimateOptions("heat_pump", {});
  assert.deepEqual(priceBounds(heatPump, "not_sure"), { min: 6500, max: 20000 });
  assert.deepEqual(priceBounds(heatPump, "comfort"), { min: 8000, max: 16000 });
  assert.deepEqual(priceBounds(estimateOptions("mini_split", { zones: "1" }), "not_sure"), { min: 4000, max: null });
});

test("the lead summary lists every range shown with its monthly example", () => {
  const summary = estimateSummary(estimateOptions("mini_split", { zones: "2" }), 60);
  assert.match(summary, /^Good \$6,000–\$8,000 \(~\$\d+–\$\d+\/mo\); Better \$8,000–\$9,500/);
  assert.match(summary, /Payment example: 60 mo at 8\.94% APR, \$0 down$/);
  assert.ok(summary.length <= 400);
});

test("GA4 funnel events fire once per attempt and carry no personal data", () => {
  const sent = [];
  const tracker = createCalculatorTracker({ calculatorType: "mini_split", totalSteps: 6, send: (name, params) => sent.push({ name, params }) });
  tracker.view();
  tracker.start();
  tracker.stepComplete(1, "project_type");
  tracker.stepComplete(1, "project_type");
  tracker.stepComplete(2, "timeline");
  tracker.complete({ project_type: "replacement", estimated_price_min: 5000, estimated_price_max: undefined });
  tracker.estimateView({ estimated_price_min: 5000 });
  tracker.estimateView({ estimated_price_min: 5000 });
  tracker.leadFormStart();
  tracker.leadFormStart();
  tracker.financingCalculate({ financing_term_months: 60 });
  tracker.financingCalculate({ financing_term_months: 36 });
  const names = sent.map((event) => event.name);
  assert.deepEqual(names, ["calculator_view", "calculator_start", "calculator_step_complete", "calculator_step_complete", "calculator_complete", "estimate_view", "lead_form_start", "financing_calculate", "financing_calculate"]);
  assert.ok(sent.every((event) => event.params.calculator_type === "mini_split" && event.params.calculator_version === "v2"));
  assert.equal("estimated_price_max" in sent[4].params, false, "empty values are left out");
  // A changed answer after a result is a new attempt.
  tracker.newAttemptIfDone();
  tracker.stepComplete(5, "zones");
  tracker.complete({});
  tracker.estimateView({});
  assert.deepEqual(sent.slice(9).map((event) => event.name), ["calculator_start", "calculator_step_complete", "calculator_complete", "estimate_view"]);
  assert.doesNotMatch(JSON.stringify(sent), /@|phone|email|first_name|\+1\d{10}/i);
});

test("both calculators show the price first and the estimate form under the results", () => {
  for (const name of ["mini-split", "heat-pump"]) {
    const html = page(name);
    const results = html.slice(html.indexOf("data-results"));
    assert.ok(results.indexOf("data-result-cards") < results.indexOf("data-instant-lead"), `${name}: cards before form`);
    assert.match(results, /<h2 id="instant-contact-title">Get Your Exact Written Estimate<\/h2>/);
    assert.match(results, /Schedule a free on-site assessment to confirm your installation requirements and receive a personalized written estimate\. No obligation\./);
    assert.match(results, /<button class="button primary" type="submit">Request My Free Estimate<\/button>/);
    assert.match(results, /<legend>Explore Monthly Payment Options<\/legend>/);
    assert.match(results, /name="financing_term" value="84" checked/);
    assert.match(results, /Estimated monthly payments are for illustrative purposes only, based on an assumed <span data-financing-apr>8\.94<\/span>% APR, the selected repayment term, \$0 down, and no origination fees\. Actual rates, terms, fees, loan amounts, and monthly payments depend on the lender and are subject to credit approval\. Acorn Finance is not a lender\./);
    assert.match(results, /annual percentage rate \(APR\)/);
    // The example terms sit right above the payment cards, with the individual-terms warning.
    assert.match(results, /data-financing-basis>Example payments use <strong><span data-financing-apr>8\.94<\/span>% APR, \$0 down, no origination fee<\/strong> and <strong><span data-financing-term>84<\/span> monthly payments<\/strong>\. Not a credit offer: your rate and terms depend on the lender and credit approval\.<\/p>\s*<div class="instant-tier-grid instant-result-grid" data-result-cards>/);
    assert.doesNotMatch(html, /6\.24|35\.99|2 to 12 years|2 to 15|up to 12 years of|years? to repay/i, `${name}: no lender-wide APR range or maximum term`);
    for (const hook of ["data-term-picker", "data-financing-basis", "data-financing-note"]) assert.match(results, new RegExp(hook), `${name}: ${hook} can be hidden by the config switch`);
    assert.match(results, /Compare financing offers from multiple lenders through Acorn Finance\. Checking your options won't impact your credit score\./);
    assert.match(results, /href="https:\/\/www\.acornfinance\.com\/pre-qualify\/\?d=UK5SN&amp;utm_medium=web_pre_qual_banner" target="_blank" rel="noopener noreferrer" data-financing-link>Check Financing Offers/);
    assert.doesNotMatch(html, /guaranteed|everyone qualifies|rebate|tax credit|Leave a phone number or email to see/i);
    assert.match(html, /<link rel="canonical" href="https:\/\/apexgroupwa\.com\/instant-estimate\//);
  }
});

test("the lead keeps the shown ranges and payments in Telegram and D1", async () => {
  let telegram = null;
  let stored = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => { telegram = JSON.parse(options.body); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  const summary = estimateSummary(estimateOptions("heat_pump", {}), 84);
  const env = { DB: { prepare() { return { bind(...values) { stored = values; return { run: async () => ({ success: true }) }; } }; } }, TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c" };
  try {
    const response = await worker.fetch(new Request("https://apexgroupwa.com/api/lead", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lead_source: "hvac_quiz", system_type: "heat_pump", preferred_contact_methods: ["email"], email: "local@example.com", area: "WA ", service: "Heat pump installation", project_type: "replacement", timeline: "asap", existing_system: "furnace_ac", ductwork: "yes", home_size: "1500_2000", system_preference: "all_electric", priorities: ["comfort"], selected_tier: "not_sure", price_range: "", estimate_summary: summary })
    }), env);
    assert.equal(response.status, 200);
    assert.match(telegram.text, /Shown on screen:<\/b> Essential \$6,500–\$13,000 \(~\$105–\$209\/mo\); Comfort/);
    assert.ok(stored.some((value) => String(value).includes("Shown: Essential $6,500–$13,000")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
