import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import worker from "../worker.js";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("old thin service hubs redirect permanently to the full service pages", async () => {
  const cases = {
    "/services/heating": "/services/furnaces",
    "/services/cooling": "/services/air-conditioning",
    "/services/service": "/services/repair-maintenance",
    "/services/heating.html": "/services/furnaces"
  };
  for (const [from, to] of Object.entries(cases)) {
    const response = await worker.fetch(new Request(`https://apexgroupwa.com${from}`), {});
    assert.equal(response.status, 301, from);
    assert.equal(response.headers.get("location"), `https://apexgroupwa.com${to}`, from);
  }
  const routed = read("wrangler.jsonc");
  for (const from of ["/services/heating", "/services/cooling", "/services/service"]) {
    assert.ok(routed.includes(`"${from}"`), `${from} must reach the worker`);
  }
});

test("the sitemap lists no redirected hubs and gives change dates", () => {
  const sitemap = read("sitemap.xml");
  assert.doesNotMatch(sitemap, /\/services\/(heating|cooling|service)</);
  assert.match(sitemap, /<loc>https:\/\/apexgroupwa\.com\/services\/mini-splits<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test("robots.txt keeps search engines off prefilled estimate URLs", () => {
  const robots = read("robots.txt");
  assert.match(robots, /^Disallow: \/get-estimate\?$/m);
  assert.match(robots, /^Disallow: \/\*\?area=$/m);
});

test("the build turns estimate query links into one crawlable URL with a #fragment", () => {
  const build = read("scripts/build.mjs");
  assert.match(build, /useHashForEstimateLinks\(filePath\)/);
  const script = read("script.js");
  assert.match(script, /location\.hash \|\| ""\)\.slice\(1\)/);
});
