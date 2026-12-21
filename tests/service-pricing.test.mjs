import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { FINANCING_CONFIG, parsePriceRange } from "../financing.js";
import { SERVICE_PRICING, renderServicePricing, serviceMinPrice, servicePaymentsEnabled, startingMonthlyPayment, startingPrice } from "../service-pricing.js";
import { getPriceRanges, HEAT_PUMP_PRICES } from "../instant-estimate.js";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const pages = { mini_split: "services/mini-splits.html", heat_pump: "services/heat-pumps.html", furnace: "services/furnaces.html" };
const winter = new Date("2026-12-12T20:00:00Z");
const afterOffer = new Date("2027-02-01T08:00:00Z");
const paymentsOn = { ...FINANCING_CONFIG, showServicePagePayments: true };
const paymentsOff = { ...FINANCING_CONFIG, showServicePagePayments: false };

test("starting prices are the approved ones", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(SERVICE_PRICING.mini_split).map(([id, tier]) => [id, tier.price])), { single_zone: 4000, two_zone: 6000, three_zone: 7500, four_zone_plus: 10000 });
  assert.deepEqual(Object.fromEntries(Object.entries(SERVICE_PRICING.heat_pump).map(([id, tier]) => [id, tier.price])), { essential: 6500, comfort: 8000, premium: 10000 });
  assert.equal(startingPrice("furnace", "standard", winter), 2500);
  assert.equal(startingPrice("furnace", "premium", winter), 3500);
});

test("monthly payments come from the shared financing formula (84 months, 8.94%)", () => {
  const expected = { 4000: 65, 6000: 97, 7500: 121, 10000: 161, 6500: 105, 8000: 129, 2500: 41, 3500: 57 };
  for (const [price, payment] of Object.entries(expected)) assert.equal(startingMonthlyPayment(Number(price)), payment, price);
});

test("furnace prices and payments return to the regular price when the winter offer ends", () => {
  assert.equal(startingPrice("furnace", "standard", afterOffer), 3500);
  assert.equal(startingPrice("furnace", "premium", afterOffer), 4500);
  assert.equal(serviceMinPrice("furnace", afterOffer), 3500);
  const html = renderServicePricing(read(pages.furnace), afterOffer, paymentsOn);
  assert.match(html, /data-price-key="furnace.standard">From \$3,500</);
  assert.match(html, /data-price-key="furnace.premium">From \$4,500</);
  assert.match(html, /data-monthly-payment="57">Est\. <strong>\$57\/mo<\/strong> with financing/);
  assert.match(html, /"lowPrice":3500/);
});

test("the HTML already holds the current prices, so pages read right before the worker runs", () => {
  for (const file of [...Object.values(pages), "index.html"]) {
    const html = read(file);
    assert.equal(renderServicePricing(html, winter, paymentsOff).replace(/<!-- SERVICE_[A-Z_]+:[a-z_.]+ -->/g, ""), html.replace(/<!-- SERVICE_[A-Z_]+:[a-z_.]+ -->/g, ""), file);
  }
});

test("pricing cards show From $X with no upper bound", () => {
  for (const [service, file] of Object.entries(pages)) {
    const html = read(file);
    const cards = [...html.matchAll(/data-price-key="([a-z_]+)\.([a-z_]+)">([^<]*)</g)].filter((match) => match[2] !== "min");
    assert.ok(cards.length >= Object.keys(SERVICE_PRICING[service]).length, file);
    for (const [, , , text] of cards) assert.match(text, /^From \$\d{1,2},\d{3}$/, `${file}: ${text}`);
    const block = html.match(/<section[^>]*data-service-pricing="[a-z_]+"[\s\S]*?<\/section>/)[0];
    assert.doesNotMatch(block.replace(/<details[\s\S]*?<\/details>/g, ""), /\$\d{1,2},\d{3}–\$|\$\d{1,2},\d{3}\+/, `${file}: no ranges in the pricing block`);
  }
});

test("payments on: each card gets the payment, the block gets the conditions", () => {
  for (const [service, file] of Object.entries(pages)) {
    const html = renderServicePricing(read(file), winter, paymentsOn);
    for (const tierId of Object.keys(SERVICE_PRICING[service])) {
      const payment = startingMonthlyPayment(startingPrice(service, tierId, winter));
      assert.match(html, new RegExp(`data-price-key="${service}\\.${tierId}">From \\$[\\d,]+</strong><p class="service-price-monthly" data-monthly-payment="${payment}">Est\\. <strong>\\$${payment}/mo</strong> with financing<a href="#`), `${file} ${tierId}`);
    }
    const id = `${service.replace(/_/g, "-")}-financing-terms`;
    assert.equal((html.match(new RegExp(`id="${id}"`, "g")) || []).length, 1, `${file}: one conditions anchor`);
    assert.match(html, /\*Estimated monthly payments are for illustrative purposes only and are based on the displayed starting price, 84 monthly payments, an assumed 8\.94% APR, \$0 down, and no origination fees\. Actual rates, terms, fees, loan amounts, and monthly payments may vary and are subject to credit approval\. Acorn Finance is not a lender\. <a href="\/rebates-financing">Financing details<\/a>/);
    assert.doesNotMatch(html, /6\.24|35\.99|2 to 12 years|guaranteed|everyone qualifies|From \$\d+\/mo|From ~\$|From About \$/i, file);
    assert.doesNotMatch(html, /SERVICE_PAYMENT|SERVICE_FINANCING_NOTE/, file);
  }
  const mini = renderServicePricing(read(pages.mini_split), winter, paymentsOn);
  assert.match(mini, /data-payment-stat="mini_split.single_zone">Est\. \$65\/mo\*</);
  assert.match(mini, /data-payment-headline="mini_split.single_zone">Est\. \$65\/mo with Financing\*</);
});

test("payments are published on the service pages (owner approved 13.12.2026)", () => {
  assert.equal(FINANCING_CONFIG.showServicePagePayments, true);
  assert.equal(servicePaymentsEnabled(), true);
  assert.match(renderServicePricing(read(pages.mini_split), winter), /data-monthly-payment="65">Est\. <strong>\$65\/mo<\/strong>/);
});

test("payments off: no payment amounts anywhere on the pages", () => {
  assert.equal(servicePaymentsEnabled(paymentsOff), false);
  assert.equal(servicePaymentsEnabled({ ...paymentsOn, showMonthlyPayments: false }), false, "the calculator switch turns service pages off too");
  for (const file of [...Object.values(pages), "index.html"]) {
    const html = renderServicePricing(read(file), winter, paymentsOff);
    assert.doesNotMatch(html, /\$\d+\/mo|SERVICE_PAYMENT|SERVICE_FINANCING_NOTE|service-financing-note/, file);
  }
  assert.match(renderServicePricing(read(pages.mini_split), winter, paymentsOff), /data-payment-headline="mini_split.single_zone">Flexible Monthly Payments</);
});

test("schema lowPrice follows the lowest visible starting price", () => {
  for (const [service, file] of Object.entries(pages)) {
    const html = renderServicePricing(read(file), winter);
    assert.match(html, new RegExp(`"lowPrice":${serviceMinPrice(service, winter)}[,}]`), file);
  }
  assert.doesNotMatch(read(pages.heat_pump), /"highPrice"/, "heat pump cards have no upper bound");
});

test("no outdated mini-split or heat pump starting prices on the service pages and the home page", () => {
  const mini = renderServicePricing(read(pages.mini_split), winter);
  assert.doesNotMatch(mini, /\$5,000|\$6,500–|\$11,000|\$58\/mo|\$175\/mo/);
  assert.match(mini, /<title>Ductless Mini-Split Installation From \$4,000 \| Apex Service Group<\/title>/);
  assert.match(mini, /installation from \$4,000 in Pierce/);
  const heat = renderServicePricing(read(pages.heat_pump), winter);
  assert.doesNotMatch(heat, /\$7,500|\$13,000|\$16,000|\$20,000|\$88\/mo|\$175\/mo/);
  const home = renderServicePricing(read("index.html"), winter);
  assert.match(home, /Starting from <span data-price-key="heat_pump.min" data-price-format="amount">\$6,500<\/span>/);
  assert.match(home, /Starting from <span data-price-key="mini_split.min" data-price-format="amount">\$4,000<\/span>/);
});

test("pricing blocks link to the calculator, the free estimate and Apex's Acorn partner page", () => {
  const acorn = FINANCING_CONFIG.financingUrl.replace(/&/g, "&amp;");
  for (const [service, file] of Object.entries(pages)) {
    const block = read(file).match(/<section[^>]*data-service-pricing="[a-z_]+"[\s\S]*?<\/section>/)[0];
    assert.ok(block.includes(`href="${acorn}" target="_blank" rel="noopener noreferrer" data-financing-link>Check Financing Offers`), file);
    // Furnace cards open the form with their own furnace (80% or 96%) instead of a generic button.
    if (service === "furnace") {
      assert.match(block, /href="\/get-estimate\?service=Furnace%20replacement&amp;furnace=80" data-furnace-choice-link="80" data-cta-location="service_pricing">Get My 80% Estimate/, file);
      assert.match(block, /href="\/get-estimate\?service=Furnace%20replacement&amp;furnace=96" data-furnace-choice-link="96" data-cta-location="service_pricing">Get My 96% Estimate/, file);
      assert.doesNotMatch(block, /is-featured/, "neither furnace is pushed on the visitor");
    } else assert.match(block, /data-cta-location="service_pricing">Get Free Estimate/, file);
    if (service !== "furnace") assert.match(block, new RegExp(`href="/instant-estimate/${service === "mini_split" ? "mini-split" : "heat-pump"}" data-service-calculator>Calculate My Installation Cost`), file);
  }
  assert.doesNotMatch(read("script.js"), /service_pricing_cta_click/, "Get Free Estimate reuses estimate_button_click");
});

test("the instant estimates start at the service-page prices, upper bounds unchanged", () => {
  const low = (range) => parsePriceRange(range).min;
  const zones = { single_zone: "1", two_zone: "2", three_zone: "3", four_zone_plus: "4_plus" };
  for (const [tier, zone] of Object.entries(zones)) {
    const ranges = getPriceRanges(zone);
    assert.equal(low(ranges.good), SERVICE_PRICING.mini_split[tier].price, `${zone}-zone Good starts at the page price`);
    assert.ok(low(ranges.good) <= low(ranges.better) && low(ranges.better) <= low(ranges.best), `${zone}-zone levels never cross`);
  }
  for (const tier of ["essential", "comfort", "premium"]) assert.equal(low(HEAT_PUMP_PRICES[tier]), SERVICE_PRICING.heat_pump[tier].price, tier);
  assert.ok(low(HEAT_PUMP_PRICES.essential) < low(HEAT_PUMP_PRICES.comfort) && low(HEAT_PUMP_PRICES.comfort) < low(HEAT_PUMP_PRICES.premium));
  assert.deepEqual(Object.values(HEAT_PUMP_PRICES).map((range) => parsePriceRange(range).max), [13000, 16000, 20000]);
  assert.deepEqual([getPriceRanges("1").good, getPriceRanges("2").good, getPriceRanges("3").good].map((range) => parsePriceRange(range).max), [6000, 8000, 9500]);
});

test("the worker renders prices on the service pages", async () => {
  const { default: worker } = await import("../worker.js");
  const html = read(pages.heat_pump).replace('data-price-key="heat_pump.essential">From $6,500', 'data-price-key="heat_pump.essential">STALE');
  const env = {
    ASSETS: { fetch: async () => new Response(html, { headers: { "content-type": "text/html" } }) },
    DB: { prepare() { return { bind() { return { first: async () => null, run: async () => ({}) }; }, first: async () => null }; } }
  };
  const response = await worker.fetch(new Request("https://apexgroupwa.com/services/heat-pumps"), env);
  const body = await response.text();
  assert.match(body, /data-price-key="heat_pump.essential">From \$6,500</);
});
