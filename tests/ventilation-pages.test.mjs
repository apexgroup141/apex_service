import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { quoteCaption } from "../quote-files.js";
import { renderSiteHeader, ventilationLinks } from "../scripts/site-navigation.mjs";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const slugs = ["commercial-ventilation", "residential-ventilation", "erv-hrv-installation", "commercial-ductwork"];

test("each ventilation page has one H1, its own title, a self canonical and a real social image", () => {
  const titles = new Set();
  for (const slug of slugs) {
    const html = read(`services/${slug}.html`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, slug);
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    assert.ok(!titles.has(title), `${slug} title is unique`);
    titles.add(title);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://apexgroupwa.com/services/${slug}" />`));
    const image = html.match(/<meta property="og:image" content="https:\/\/apexgroupwa\.com(\/[^"]+)"/)[1];
    assert.ok(fs.existsSync(new URL(`..${image}`, import.meta.url)), `${slug} og:image exists`);
    assert.doesNotMatch(html, /noindex/i);
  }
});

test("illustrations are marked as examples and never used as Apex project photos", () => {
  for (const slug of slugs) {
    const html = read(`services/${slug}.html`);
    assert.match(html, /<figcaption>Illustrative example<\/figcaption>/, slug);
    const projectBlocks = html.match(/class="(ductwork-project-card|vent-installations)[\s\S]*?<\/section>/g) || [];
    assert.ok(projectBlocks.length, `${slug} shows a real project`);
    for (const block of projectBlocks) assert.doesNotMatch(block, /assets\/ventilation\//, slug);
  }
});

test("estimate links use only the four known service slugs, and plans only on commercial pages", () => {
  for (const slug of slugs) {
    const html = read(`services/${slug}.html`);
    for (const [, service, rest] of html.matchAll(/href="\/get-estimate\?service=([a-z-]+)([^"]*)"/g)) {
      assert.equal(service, slug);
      if (rest) assert.equal(rest, "&amp;intent=plans");
    }
    assert.equal(html.includes("intent=plans"), slug.startsWith("commercial-"), slug);
  }
  const script = read("script.js");
  for (const slug of slugs) assert.match(script, new RegExp(`slug: "${slug}"`));
});

test("the sitemap lists each ventilation page exactly once", () => {
  const sitemap = read("sitemap.xml");
  for (const slug of slugs) {
    assert.equal(sitemap.split(`<loc>https://apexgroupwa.com/services/${slug}</loc>`).length - 1, 1, slug);
  }
});

test("the header has a Ventilation menu next to Ductwork and marks the current page", () => {
  assert.deepEqual(ventilationLinks.map(([, href]) => href), slugs.map((slug) => `/services/${slug}`));
  const header = renderSiteHeader("/services/erv-hrv-installation");
  assert.match(header, /href="\/services\/ductwork">Ductwork<\/a><div class="nav-item has-menu is-current"><button class="nav-trigger" type="button" aria-expanded="false" aria-controls="ventilation-menu" data-submenu-toggle>Ventilation/);
  assert.match(header, /<a href="\/services\/erv-hrv-installation" aria-current="page">ERV &amp; HRV Installation<\/a>/);
  assert.doesNotMatch(renderSiteHeader("/"), /has-menu is-current"><button[^>]*ventilation-menu/);
});

test("files from the commercial pages reach Telegram as project plans, other files stay quotes", () => {
  const lead = { id: 7, name: "Test", phone: "+12065550100" };
  assert.match(quoteCaption({ ...lead, service: "Commercial Ductwork" }, 0, 2), /^Project plans & photos \(1 of 2\)/);
  assert.match(quoteCaption({ ...lead, service: "Commercial Ventilation" }, 0, 1), /^Project plans & photos/);
  assert.match(quoteCaption({ ...lead, service: "Heat pump installation" }, 0, 1), /^Quote from another company/);
});
