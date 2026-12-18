import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { quoteCaption } from "../quote-files.js";
import { renderMobileCtaBar, renderSiteHeader, renderVentilationPlansBlock, ventilationLinks, ventilationServices } from "../scripts/site-navigation.mjs";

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

test("estimate links use only the page's own slug; the plans link comes from the shared block", () => {
  for (const slug of slugs) {
    const html = read(`services/${slug}.html`);
    for (const [, service, rest] of html.matchAll(/href="\/get-estimate\?service=([a-z-]+)([^"]*)"/g)) {
      assert.equal(service, slug);
      if (rest) assert.equal(rest, "&amp;intent=plans");
    }
    assert.equal((html.match(/<!-- VENTILATION_PLANS_BLOCK( alt)? -->/g) || []).length, 1, `${slug} has one plans block`);
    assert.ok(html.indexOf("VENTILATION_PLANS_BLOCK") < html.indexOf('aria-labelledby="faq-title"'), `${slug} plans block sits before the FAQ`);
    assert.equal((html.match(/Free on-site estimates for ventilation installation\./g) || []).length, 1, slug);
    assert.doesNotMatch(html, /What to send for a commercial estimate|What helps us price a ductwork project/, `${slug} has no second plans block`);
  }
  const script = read("script.js");
  for (const slug of slugs) assert.match(script, new RegExp(`slug: "${slug}"`));
  assert.deepEqual(ventilationServices.map(({ slug }) => slug), slugs);
});

test("the shared plans block links to its own service, with and without plans", () => {
  for (const slug of slugs) {
    const block = renderVentilationPlansBlock(`/services/${slug}`);
    assert.match(block, /<h2 id="plans-title">Already Have Ventilation Plans\?<\/h2>/);
    assert.match(block, /There’s no charge for this site visit\./);
    assert.match(block, new RegExp(`href="/get-estimate#service=${slug}&amp;intent=plans"[^>]*>Submit Plans for Pricing</a>`));
    assert.match(block, new RegExp(`href="/get-estimate#service=${slug}"[^>]*>No plans yet\\? Request a free on-site estimate\\.</a>`));
    assert.match(block, /Up to 5 files, 10 MB each\./);
    assert.doesNotMatch(block, /CAD|DWG/i);
    assert.equal(block.includes("What to include"), slug.startsWith("commercial-"), slug);
  }
  assert.equal(renderVentilationPlansBlock("/services/ductwork"), "");
});

test("header and phone-bar estimate buttons keep the ventilation service, other pages keep the plain form", () => {
  for (const slug of slugs) {
    assert.match(renderSiteHeader(`/services/${slug}`), new RegExp(`class="estimate-cta" href="/get-estimate#service=${slug}"`));
    assert.match(renderMobileCtaBar(`/services/${slug}`), new RegExp(`class="mobile-cta-estimate" href="/get-estimate#service=${slug}"`));
  }
  for (const route of ["/", "/services/ductwork", "/services/repair-maintenance"]) {
    assert.match(renderSiteHeader(route), /class="estimate-cta" href="\/get-estimate"/);
    assert.match(renderMobileCtaBar(route), /class="mobile-cta-estimate" href="\/get-estimate"/);
  }
});

test("the estimate form promises a free visit and no 10-year warranty for ventilation", () => {
  const form = read("get-estimate.html");
  assert.match(form, /data-free-visit hidden>Your on-site visit for an installation estimate is free\.<\/p>/);
  assert.equal((form.match(/data-standard-warranty/g) || []).length, 2);
  assert.match(form, /data-ventilation-warranty hidden>Ask us about equipment and labor warranties for your project\./);
  const script = read("script.js");
  assert.match(script, /if \(isVentilation && plansIntent\) openQuoteUpload\(\);/);
  assert.doesNotMatch(script.slice(script.indexOf("const ventilationModes"), script.indexOf("const leadForm")), /24 hours|another company/);
});

test("the home page has one H1 for heating, cooling and ventilation", () => {
  const html = read("index.html");
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<h1>Heating, Cooling &amp; Ventilation for Puget Sound Homes and Businesses<\/h1>/);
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

test("files from all four ventilation types reach Telegram as project plans, other files stay quotes", () => {
  const lead = { id: 7, name: "Test", phone: "+12065550100" };
  assert.match(quoteCaption({ ...lead, service: "Commercial Ductwork" }, 0, 2), /^Project plans & photos \(1 of 2\)/);
  assert.match(quoteCaption({ ...lead, service: "Commercial Ventilation" }, 0, 1), /^Project plans & photos/);
  assert.match(quoteCaption({ ...lead, service: "Residential Ventilation" }, 0, 1), /^Project plans & photos/);
  assert.match(quoteCaption({ ...lead, service: "ERV & HRV Installation" }, 0, 1), /^Project plans & photos/);
  assert.match(quoteCaption({ ...lead, service: "Heat pump installation" }, 0, 1), /^Quote from another company/);
});
