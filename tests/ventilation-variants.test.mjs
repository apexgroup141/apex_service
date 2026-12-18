import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import worker from "../worker.js";
import {
  VENTILATION_H1,
  VENTILATION_INTRO,
  VENTILATION_VARIANT_PATHS,
  applyVentilationVariant,
  resolveVentilationVariant
} from "../ventilation-variants.js";

const pageFile = (path) => `services/${path.split("/").pop()}.html`;
const source = (path) => fs.readFileSync(new URL(`../${pageFile(path)}`, import.meta.url), "utf8");

const env = {
  ASSETS: {
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      return VENTILATION_VARIANT_PATHS.includes(path)
        ? new Response(source(path), { headers: { "Content-Type": "text/html", "Cache-Control": "public, max-age=0, must-revalidate" } })
        : new Response("Not found", { status: 404 });
    }
  }
};

const load = async (pathAndQuery) => {
  const response = await worker.fetch(new Request(`https://apexgroupwa.com${pathAndQuery}`), env);
  return { response, html: await response.text() };
};

const h1s = (html) => [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1]);
const intro = (html) => html.match(/<p data-va="intro">([\s\S]*?)<\/p>/)?.[1];
const esc = (value) => value.replaceAll("&", "&amp;");
const head = (html) => html.slice(0, html.indexOf("</head>"));

test("each ventilation page marks exactly one H1 and one intro paragraph", () => {
  for (const path of VENTILATION_VARIANT_PATHS) {
    const html = source(path);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, path);
    assert.equal((html.match(/data-va="h1"/g) || []).length, 1, path);
    assert.equal((html.match(/data-va="intro"/g) || []).length, 1, path);
  }
});

test("the 26 variants keep the copy the owner approved (Apex_H1.json + Apex_Intro.json, 18.12.2026)", () => {
  // Any wording change must be re-approved; update this hash only together with that approval.
  const digest = createHash("sha256").update(JSON.stringify([VENTILATION_H1, VENTILATION_INTRO])).digest("hex");
  assert.equal(digest, "a550490c2ced456011ee86f4b8fb4bfe851c1f846265af1dc98d1e5e98c1071a");
  let count = 0;
  for (const path of VENTILATION_VARIANT_PATHS) {
    assert.deepEqual(Object.keys(VENTILATION_H1[path]), Object.keys(VENTILATION_INTRO[path]), path);
    count += Object.keys(VENTILATION_H1[path]).length;
  }
  assert.equal(count, 26);
});

test("copy stays inside the agreed scope", () => {
  const all = VENTILATION_VARIANT_PATHS.flatMap((path) => [...Object.values(VENTILATION_H1[path]), ...Object.values(VENTILATION_INTRO[path])]).join(" ");
  assert.doesNotMatch(all, /\$|rebate|tax credit|guarantee/i);
  assert.match(VENTILATION_INTRO["/services/commercial-ventilation"].restaurant, /^We review fresh air and general exhaust/);
  assert.match(VENTILATION_INTRO["/services/commercial-ventilation"].restaurant, /Grease hood systems are outside this scope\.$/);
  assert.match(VENTILATION_INTRO["/services/commercial-ventilation"].cafe, /Kitchen hood work needs a separate review\.$/);
  assert.doesNotMatch(VENTILATION_INTRO["/services/commercial-ventilation"].salon, /install/i);
});

test("every one of the 26 codes swaps both the H1 and the intro, and nothing else", async () => {
  for (const path of VENTILATION_VARIANT_PATHS) {
    const plain = source(path);
    for (const code of Object.keys(VENTILATION_H1[path])) {
      const { response, html } = await load(`${path}?va=${code}`);
      assert.equal(response.status, 200);
      assert.deepEqual(h1s(html), [esc(VENTILATION_H1[path][code])], `${path} ${code}`);
      assert.equal(intro(html), esc(VENTILATION_INTRO[path][code]), `${path} ${code}`);
      assert.equal(head(html), head(plain), `${path} ${code}: title, description, canonical and schema stay the same`);
      assert.equal(response.headers.get("Cache-Control"), "private, max-age=300");
      // Everything outside the two marked elements is byte-identical.
      const strip = (value) =>
        value.replace(/(<h1 data-va="h1">)[\s\S]*?(<\/h1>)/, "$1$2").replace(/(<p data-va="intro">)[\s\S]*?(<\/p>)/, "$1$2");
      assert.equal(strip(html), strip(plain), `${path} ${code}`);
    }
  }
});

test("the plain URL and every invalid code serve the original page untouched", async () => {
  const path = "/services/commercial-ventilation";
  const plain = source(path);
  const cases = [
    "",
    "?va=",
    "?va=Restaurant",
    "?va=restaurant&va=cafe",
    "?va=restaurant&va=restaurant",
    "?va=erv",
    "?va=hrv",
    "?va=toString",
    "?va=__proto__",
    "?va=constructor",
    "?va=restaurant%20",
    "?va=%3Cscript%3Ealert(1)%3C%2Fscript%3E",
    `?va=${"a".repeat(200)}`,
    "?va={keyword}",
    "?VA=restaurant",
    "?lpv=hp-install"
  ];
  for (const query of cases) {
    const { response, html } = await load(`${path}${query}`);
    assert.equal(html, plain, query || "(no query)");
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=0, must-revalidate", query || "(no query)");
  }
  const office = await load("/services/erv-hrv-installation?va=office");
  assert.equal(office.html, source("/services/erv-hrv-installation"));
});

test("ad tags and the plans intent next to va do not change the result", async () => {
  const erv = await load("/services/erv-hrv-installation?va=erv&utm_source=qa");
  assert.deepEqual(h1s(erv.html), ["ERV Installation in Puget Sound"]);
  const tagged = await load("/services/commercial-ventilation?gclid=abc&utm_source=google&va=restaurant&gbraid=x&wbraid=y");
  assert.deepEqual(h1s(tagged.html), ["Restaurant Ventilation Installation"]);
  assert.match(intro(tagged.html), /^We review fresh air and general exhaust/);
  // The estimate links keep their own service and plans intent.
  assert.match(tagged.html, /href="\/get-estimate\?service=commercial-ventilation&amp;intent=plans"/);
  assert.doesNotMatch(tagged.html, /va=restaurant/);
});

test("one trailing slash is the same page; other paths never get a variant", () => {
  assert.equal(resolveVentilationVariant(new URL("https://apexgroupwa.com/services/commercial-ductwork/?va=spiral"))?.h1, "Spiral Ductwork Installation");
  assert.equal(resolveVentilationVariant(new URL("https://apexgroupwa.com/services/commercial-ductwork//?va=spiral")), null);
  assert.equal(resolveVentilationVariant(new URL("https://apexgroupwa.com/services/ductwork?va=spiral")), null);
  assert.equal(resolveVentilationVariant(new URL("https://apexgroupwa.com/services/commercial-ventilation.html?va=gym")), null);
});

test("the swap writes text only and needs both markers", () => {
  const variant = { h1: "<img src=x onerror=alert(1)>", intro: "a & b" };
  const html = applyVentilationVariant('<h1 data-va="h1">x</h1><p data-va="intro">y</p>', variant);
  assert.equal(html, '<h1 data-va="h1">&lt;img src=x onerror=alert(1)&gt;</h1><p data-va="intro">a &amp; b</p>');
  assert.equal(applyVentilationVariant('<h1 data-va="h1">x</h1><p>y</p>', variant), '<h1 data-va="h1">x</h1><p>y</p>');
});

test("wrangler sends the four ventilation pages through the worker", () => {
  const config = fs.readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  for (const path of VENTILATION_VARIANT_PATHS) assert.ok(config.includes(`"${path}"`), path);
});
