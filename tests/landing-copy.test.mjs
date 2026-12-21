import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");

const htmlFiles = (dir) => fs.readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) => {
  const relative = path.posix.join(dir, entry.name);
  if (entry.isDirectory()) return htmlFiles(`${relative}/`);
  return entry.name.endsWith(".html") ? [relative] : [];
});

const sitePages = [
  ...fs.readdirSync(new URL("./", root)).filter((name) => name.endsWith(".html")),
  ...["services/", "instant-estimate/", "landing/", "areas/", "projects/"].flatMap((dir) => (fs.existsSync(new URL(dir, root)) ? htmlFiles(dir) : []))
];

test("no page still offers the old 2-year warranty or a paid labor extension", () => {
  for (const file of sitePages) {
    const text = read(file).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.doesNotMatch(text, /2[- ]year workmanship/i, file);
    assert.doesNotMatch(text, /extended labor (coverage|warranty)/i, file);
    assert.doesNotMatch(text, /labor warranty available/i, file);
    for (const match of text.matchAll(/up to (12|twelve)[- ]years?[^.]*/gi)) {
      assert.match(match[0], /depending on (the equipment )?brand/i, `${file}: ${match[0]}`);
    }
  }
});

test("the AC page has no placeholder and no unapproved price", () => {
  const ac = read("services/air-conditioning.html");
  assert.doesNotMatch(ac, /Owner Confirmation/i);
  assert.match(ac, /Central AC pricing depends on system size, coil and ductwork\. Request a free in-home estimate for a written quote\./);
  assert.doesNotMatch(ac.replace(/<script[\s\S]*?<\/script>/g, ""), /From \$\d/);
  assert.match(ac, /<!-- GOOGLE_RATING_BADGE -->/);
});

test("approved starting prices and the service area appear in each landing page hero", () => {
  const heroOf = (file) => read(file).match(/<section class="[^"]*hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
  const area = "Serving homeowners in Tacoma, Olympia, Seattle and across Pierce, King &amp; Thurston counties.";
  // Starting prices come from service-pricing.js (the worker re-renders the data-price-key text).
  assert.match(heroOf("services/heat-pumps.html"), /Heat Pumps <span data-price-key="heat_pump.min">From \$6,500<\/span>/);
  assert.match(heroOf("services/mini-splits.html"), /Mini Splits <span data-price-key="mini_split.min">From \$4,000<\/span> Installed/);
  assert.match(heroOf("services/furnaces.html"), /80% AFUE gas furnace<\/h2><p class="furnace-offer-card-price"><span data-price-key="furnace.standard">From \$2,500<\/span> installed/);
  assert.match(heroOf("services/furnaces.html"), /96% AFUE gas furnace<\/h2><p class="furnace-offer-card-price"><span data-price-key="furnace.premium">From \$3,500<\/span> installed/);
  for (const file of ["services/heat-pumps.html", "services/mini-splits.html", "services/furnaces.html", "services/air-conditioning.html"]) {
    assert.ok(heroOf(file).includes(area), file);
  }
  assert.match(heroOf("services/mini-splits.html"), /<h1[^>]*>Ductless Mini-Split Installation<\/h1>/);
  assert.match(heroOf("services/mini-splits.html"), /Prefer an on-site visit\? <a href="\/get-estimate\?service=Mini-split%20installation">Get Free Estimate<\/a>/);
  assert.match(heroOf("services/mini-splits.html"), /Installed from <span data-price-key="mini_split.min" data-price-format="amount">\$4,000<\/span>/);
  assert.doesNotMatch(heroOf("services/mini-splits.html"), /class="button primary heat-pump-hero-estimate"/);
  assert.match(heroOf("services/mini-splits.html"), /See My Options &amp; Pricing/);
});

test("ad landing heroes lead with the included 10-year labor warranty and explain it below", () => {
  for (const file of ["services/heat-pumps.html", "services/mini-splits.html", "services/furnaces.html", "services/air-conditioning.html"]) {
    const page = read(file);
    const hero = page.match(/<section class="[^"]*hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
    assert.match(hero, /<span>10-Year Labor Warranty Included<\/span>/, file);
    const warranty = page.match(/<section[^>]*id="warranty"[\s\S]*?<\/section>/)?.[0] || "";
    assert.match(warranty, /10-year labor warranty<\/strong> included with every installation and system replacement/, file);
    assert.match(warranty, /Manufacturer parts warranty up to 12 years<\/strong>, depending on the equipment brand/, file);
  }
});

test("both instant estimates show the price range first and the estimate form under it", () => {
  for (const file of ["instant-estimate/heat-pump.html", "instant-estimate/mini-split.html"]) {
    const page = read(file);
    const results = page.indexOf("data-results");
    const contact = page.indexOf("data-contact");
    assert.ok(results > 0 && contact > results, file);
    assert.ok(contact > page.indexOf("data-result-cards", results), `${file}: the form comes after the price cards`);
    assert.ok(contact > page.indexOf("instant-disclaimer", results), `${file}: the form comes after the planning disclaimer`);
    assert.match(page, /Range Is Ready/);
    assert.match(page, /Request My Free Estimate/);
    assert.doesNotMatch(page, /Show My Price Range|Leave a phone number or (an )?email/, file);
    assert.match(page, /<a class="button instant-call-button" href="tel:\+12532821126" data-instant-call>Rather talk\? Call \(253\) 282-1126<\/a>/, file);
    assert.match(page, /<!-- GOOGLE_RATING_BADGE -->/, file);
    assert.match(page, /data-step="2" data-name="timeline"[\s\S]*?value="asap"[\s\S]*?value="1_3_months"[\s\S]*?value="researching"/, `${file}: timeline question comes second`);
    assert.doesNotMatch(page, /rebate/i, file);
    assert.doesNotMatch(page, /name="first_name"[^>]*required/, `${file}: name must stay optional`);
    assert.doesNotMatch(page, /No contact information is required/, file);
    assert.doesNotMatch(page, /name="phone"[^>]*required/, `${file}: phone must stay optional`);
    assert.doesNotMatch(page, /name="email"[^>]*required/, `${file}: email must stay optional`);
  }
  const quiz = read("instant-estimate.js");
  assert.doesNotMatch(quiz, /textContent = ranges\?\.\[tier\]/);
  assert.doesNotMatch(quiz, /planning range: \$\{range\}/);
  assert.equal((quiz.match(/timeline: state\.answers\.timeline/g) || []).length, 2);
  assert.equal((quiz.match(/rememberEstimateResult\("Your /g) || []).length, 2);
  for (const call of quiz.matchAll(/rememberEstimateResult\("Your /g)) {
    assert.ok(quiz.lastIndexOf("trackAcceptedLead(track, payload,", call.index) > quiz.lastIndexOf("ok !== true", call.index));
  }
  assert.match(read("thank-you.html"), /data-estimate-result hidden/);
  assert.match(read("script.js"), /apex_instant_estimate_result/);
});

test("the AC page is served through the Worker so the rating badge renders", () => {
  assert.match(read("wrangler.jsonc"), /"\/services\/air-conditioning"/);
  assert.match(read("worker.js"), /url\.pathname === "\/services\/air-conditioning"/);
});

test("the mini-split hero asks the room question and the calculator skips it when answered", () => {
  const hero = read("services/mini-splits.html").match(/<section class="[^"]*hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
  assert.match(hero, /How many rooms do you want to heat &amp; cool\?/);
  const quiz = read("instant-estimate/mini-split.html");
  for (const value of ["1", "2", "3", "4_plus"]) {
    assert.ok(hero.includes(`href="/instant-estimate/mini-split?zones=${value}"`), value);
    assert.match(quiz, new RegExp(`name="zones" value="${value}"`), `calculator has zones=${value}`);
  }
  const script = read("instant-estimate.js");
  assert.match(script, /pageParams\.get\(name\)/);
  assert.match(script, /showStep\(nextOpenStep\(1\)/);
});
