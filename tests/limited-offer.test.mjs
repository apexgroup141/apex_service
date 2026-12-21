import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const pages = ["services/heat-pumps.html", "services/mini-splits.html", "areas/seattle.html", "instant-estimate/heat-pump.html", "instant-estimate/mini-split.html"];

test("every $500 winter offer carries its end date so it hides itself after January 31", () => {
  for (const page of pages) {
    const html = read(page);
    const deals = html.match(/<div class="limited-offer[^"]*"[^>]*>(?:(?!<\/div>).)*Winter offer: \$500 off/gs) || [];
    assert.ok(deals.length >= 1, page);
    for (const deal of html.matchAll(/<div[^>]*>\s*<p><strong>Winter offer/g)) {
      assert.match(deal[0], /data-offer-ends="2027-02-01"/, page);
    }
    assert.match(html, /January 31, 2027/, page);
    assert.doesNotMatch(html.match(/<div class="limited-offer[\s\S]*?<\/div>(?:<p[\s\S]*?<\/p><\/div>)?/)[0], /rebate|tax credit|PSE/i, page);
  }
});

test("the second-opinion link prefills a note for the owner", () => {
  for (const page of ["services/heat-pumps.html", "services/mini-splits.html", "areas/seattle.html"]) {
    assert.match(read(page), /href="\/get-estimate\?[^"]*offer=second-opinion"/, page);
  }
  const script = read("script.js");
  assert.match(script, /"second-opinion": "Second opinion:/);
  assert.match(script, /data-offer-ends/);
});

test("the furnace page shows both winter prices up to January 31, 2027 and lets the visitor pick the path", () => {
  const page = readFileSync(new URL("../services/furnaces.html", import.meta.url), "utf8");
  const hero = page.match(/<section class="[^"]*hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
  assert.match(hero, /<p class="furnace-offer-terms" data-offer-ends="2027-02-01"><strong>Winter offer:<\/strong> sign your Apex estimate by January 31, 2027\. One offer per home\. Cannot be combined with other offers\./);
  assert.match(hero, /<span data-offer-ends="2027-02-01">Up to 90,000 BTU\. Like-for-like replacement using your existing ductwork, venting and gas line\.<\/span>/);
  assert.match(hero, /<strong data-offer-ends="2027-02-01">Free ecobee smart thermostat\. <\/strong>/);
  assert.match(hero, /<li data-offer-ends="2027-02-01">Permit included<\/li>/);
  // Every promise of the winter prices hides itself with the offer; plain prices come from service-pricing.js.
  for (const offer of page.match(/<[^>]*data-offer-ends[^>]*>[^<]*(?:<strong>[^<]*<\/strong>)?[^<]*\$2,500/g) || []) assert.match(offer, /data-offer-ends="2027-02-01"/);
  assert.doesNotMatch(page.replace(/<[^>]*data-price-key[^>]*>[^<]*<\/[a-z]+>/g, "").replace(/<([a-z]+)[^>]*data-offer-ends[\s\S]*?<\/\1>/g, ""), /\$2,500|ecobee/, "no winter price or ecobee outside the expiring blocks");
  assert.match(hero, /Is your furnace still working\?/);
  assert.ok(hero.includes('href="tel:+12532821126">No Heat? Call Now'));
  assert.ok(hero.includes("furnace=works"));
  assert.ok(hero.includes(">Get a Free Estimate</a>"));
  assert.doesNotMatch(hero, /It still works: get my price/);
  assert.equal((hero.match(/furnace-hero-quiz-options[\s\S]*?<\/div>/)?.[0].match(/<a /g) || []).length, 2);
  assert.match(hero, /<a href="#furnace-pricing">Compare Options<\/a>/);
  assert.match(hero, /furnace=unsure" data-furnace-choice-link="unsure"[^>]*>Not sure\? Help me choose<\/a>/);
  assert.match(hero, /<a href="\/services\/repair-maintenance">Need a repair\? \$50 diagnostic visit<\/a> We credit the \$50 toward your repair when Apex does the work\./);
  assert.doesNotMatch(hero.replace(/<[^>]+>/g, " "), /rebate|tax credit|PSE|free diagnostic/i);
  // One benefit strip, no heat pump offer in the hero; the heat pump offer sits below the comparison.
  assert.doesNotMatch(page, /mini-split-trust-line|heat-pump-commercial-strip/);
  assert.doesNotMatch(hero, /heat pump/i);
  assert.ok(page.indexOf('id="furnace-pricing"') < page.indexOf("furnace-heat-pump-alt"));
  const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
  assert.match(script, /furnaceNotes\[params\.get\("furnace"\)\]/);
});

test("each hero offer has a blue claim button that tags the lead with the offer", () => {
  const script = read("script.js");
  // The furnace page has its own 80% / 96% buttons now; its old winter-furnace links keep working.
  assert.match(script, /"winter-furnace": "Winter offer:/);
  for (const [page, key] of [["services/heat-pumps.html", "winter-heat-pump"], ["services/mini-splits.html", "winter-mini-split"], ["areas/seattle.html", "winter-500"]]) {
    const deal = read(page).match(/<div class="limited-offer-deal"[\s\S]*?<\/div>/)[0];
    assert.match(deal, new RegExp(`<a class="limited-offer-cta" href="/get-estimate\\?[^"]*offer=${key}">Claim this offer: free estimate</a>`), page);
    assert.match(script, new RegExp(`"${key}": "Winter offer:`), key);
  }
});

test("the furnace page offers an urgent no-heat replacement that ticks the urgent box on the form", () => {
  const page = read("services/furnaces.html");
  const form = read("get-estimate.html");
  const script = read("script.js");
  assert.match(page, /<strong>No Heat\? Get Your Furnace Replaced Within 24 Hours<\/strong><\/p><small>Fast gas furnace replacement within 24 hours of your request for standard like-for-like installations\.<\/small>/);
  assert.match(page, /offer=no-heat-furnace">Get a Free Estimate<\/a>/);
  assert.match(page, /class="no-heat-call" href="tel:\+12532821126"/);
  assert.match(page, /href="\/get-estimate\?service=Furnace%20replacement&amp;urgent=no-heat&amp;offer=no-heat-furnace"/);
  assert.match(form, /<input type="checkbox" name="urgent" value="yes" data-urgent-field \/>/);
  assert.match(script, /params\.get\("urgent"\) === "no-heat"/);
  assert.match(script, /"no-heat-furnace":/);
});
