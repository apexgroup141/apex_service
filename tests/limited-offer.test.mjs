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

test("the furnace page offers replacement from $2,500 until January 31, 2027 and asks if the furnace still works", () => {
  const page = readFileSync(new URL("../services/furnaces.html", import.meta.url), "utf8");
  const hero = page.match(/<section class="[^"]*hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
  assert.match(hero, /<div class="limited-offer" data-offer-ends="2027-02-01">/);
  assert.match(hero, /Winter offer: gas furnace replacement from \$2,500<\/strong> installed, for a standard 80% efficiency furnace up to 90,000 BTU, when you sign your Apex estimate by January 31, 2027/);
  assert.match(hero, /free ecobee smart thermostat/);
  for (const offer of page.match(/<[^>]*data-offer-ends[^>]*>[^<]*(?:<strong>[^<]*<\/strong>)?[^<]*\$2,500/g) || []) assert.match(offer, /data-offer-ends="2027-02-01"/);
  assert.equal((page.match(/\$2,500/g) || []).length >= 4, true);
  assert.match(hero, /Is your furnace still working\?/);
  assert.ok(hero.includes('href="tel:+12532821126">No heat right now'));
  assert.ok(hero.includes("furnace=works"));
  assert.equal((hero.match(/furnace-hero-quiz-options[\s\S]*?<\/div>/)?.[0].match(/<a /g) || []).length, 2);
  assert.doesNotMatch(hero, /furnace-hero-pricing-link/);
  assert.doesNotMatch(hero.replace(/<[^>]+>/g, " "), /rebate|tax credit|PSE/i);
  const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
  assert.match(script, /furnaceNotes\[params\.get\("furnace"\)\]/);
});

test("each hero offer has a blue claim button that tags the lead with the offer", () => {
  const script = read("script.js");
  for (const [page, key] of [["services/furnaces.html", "winter-furnace"], ["services/heat-pumps.html", "winter-heat-pump"], ["services/mini-splits.html", "winter-mini-split"], ["areas/seattle.html", "winter-500"]]) {
    const deal = read(page).match(/<div class="limited-offer-deal"[\s\S]*?<\/div>/)[0];
    assert.match(deal, new RegExp(`<a class="limited-offer-cta" href="/get-estimate\\?[^"]*offer=${key}">Claim this offer: free estimate</a>`), page);
    assert.match(script, new RegExp(`"${key}": "Winter offer:`), key);
  }
});

test("the furnace page offers an urgent no-heat replacement that ticks the urgent box on the form", () => {
  const page = read("services/furnaces.html");
  const form = read("get-estimate.html");
  const script = read("script.js");
  assert.match(page, /No heat\? Furnace replaced within 12–24 hours of your approved estimate\./);
  assert.match(page, /class="no-heat-call" href="tel:\+12532821126"/);
  assert.match(page, /href="\/get-estimate\?service=Furnace%20replacement&amp;urgent=no-heat&amp;offer=no-heat-furnace"/);
  assert.match(form, /<input type="checkbox" name="urgent" value="yes" data-urgent-field \/>/);
  assert.match(script, /params\.get\("urgent"\) === "no-heat"/);
  assert.match(script, /"no-heat-furnace":/);
});
