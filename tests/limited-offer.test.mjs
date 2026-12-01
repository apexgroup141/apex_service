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
