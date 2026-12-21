const serviceLinks = [
  ["Heat Pumps", "/services/heat-pumps"],
  ["Mini Splits", "/services/mini-splits"],
  ["Air Conditioning", "/services/air-conditioning"],
  ["Furnaces", "/services/furnaces"],
  ["Ductwork", "/services/ductwork"],
  ["Repair & Maintenance", "/services/repair-maintenance"],
  ["Financing", "/rebates-financing"]
];

// The one list of ventilation routes: menu, header and phone-bar estimate links, and the plans block.
// The slugs match ventilationModes in script.js (a test checks it).
export const ventilationServices = [
  {
    label: "Commercial Ventilation",
    slug: "commercial-ventilation",
    include: ["Project city and intended use", "Approximate floor area and ceiling height", "Expected occupancy and hours", "Target opening date", "Mechanical sheets and equipment schedule, if available", "A sketch or a few site photos"]
  },
  { label: "Residential Ventilation", slug: "residential-ventilation" },
  { label: "ERV & HRV Installation", slug: "erv-hrv-installation" },
  {
    label: "Commercial Ductwork",
    slug: "commercial-ductwork",
    include: ["Mechanical drawings and revision date", "Reflected ceiling plan and ceiling height", "Equipment connection sizes", "Bid date and schedule", "Photos down each proposed run", "Exposed or concealed finish"]
  }
].map((service) => ({ ...service, path: `/services/${service.slug}` }));

// Ventilation pages sit in their own menu next to Ductwork (residential duct systems).
export const ventilationLinks = ventilationServices.map(({ label, path }) => [label, path]);

export const ventilationServiceForPath = (pathname = "/") =>
  ventilationServices.find(({ path }) => path === normalizePath(pathname)) || null;

export const ventilationEstimateHref = (slug, plans = false) => `/get-estimate#service=${slug}${plans ? "&amp;intent=plans" : ""}`;

// Same limits as quote-files.js and the form's own check. No CAD formats.
// The furnace page's header and mobile bar open the form on furnace replacement; the worker
// adds the ad variant's choice (furnace-offers.js) and script.js the furnace picked on the page.
export const pageEstimateHref = (pathname = "/") =>
  normalizePath(pathname) === "/services/furnaces" ? "/get-estimate#service=Furnace%20replacement" : "/get-estimate";

export const PLAN_FILE_LIMITS_TEXT = "PDF, Word, JPG, PNG, WebP, GIF or HEIC files. Up to 5 files, 10 MB each.";

// Shared "Already Have Ventilation Plans?" block. Pages place <!-- VENTILATION_PLANS_BLOCK --> before the FAQ.
export function renderVentilationPlansBlock(pathname, { alt = false } = {}) {
  const service = ventilationServiceForPath(pathname);
  if (!service) return "";
  const steps = ["Submit Your Plans", "Receive a Preliminary Estimate", "Schedule a Free Site Visit"]
    .map((step, index) => `<li><span class="vent-plans-step-number" aria-hidden="true">${index + 1}</span><strong>${step}</strong></li>`)
    .join("");
  const include = service.include
    ? `<div class="vent-plans-include"><h3>What to include</h3><ul class="check-list">${service.include.map((item) => `<li>${item}</li>`).join("")}</ul></div>`
    : "";
  return `<section class="content-section${alt ? " alt" : ""} vent-plans" aria-labelledby="plans-title" data-ventilation-plans>
      <div class="vent-plans-card${include ? " has-include" : ""}">
        <div class="vent-plans-copy">
          <h2 id="plans-title">Already Have Ventilation Plans?</h2>
          <p>Send us your drawings, mechanical plans or equipment specifications. We’ll review them and provide a preliminary estimate for the installation.</p>
          <p>For an accurate written quote, we’ll need to visit your home or business to confirm measurements, access and installation requirements. <strong>There’s no charge for this site visit.</strong></p>
        </div>
        ${include}
        <ol class="vent-plans-steps">${steps}</ol>
        <div class="vent-plans-actions">
          <a class="button primary" href="${ventilationEstimateHref(service.slug, true)}" data-cta-location="plans_block">Submit Plans for Pricing</a>
          <a class="text-link vent-plans-secondary" href="${ventilationEstimateHref(service.slug)}" data-cta-location="plans_block_no_plans">No plans yet? Request a free on-site estimate.</a>
        </div>
        <p class="vent-plans-files">${PLAN_FILE_LIMITS_TEXT}</p>
      </div>
    </section>`;
}

const aboutLinks = [
  ["About Apex Service Group", "/about"],
  ["Our Projects", "/projects"],
  ["Customer Reviews", "/reviews"],
  ["HVAC Tips & Guides", "/blog"]
];

const normalizePath = (pathname) => pathname.replace(/index\.html$/, "").replace(/\.html$/, "") || "/";

const navLink = ([label, href], currentPath, className = "") => {
  const active = normalizePath(href) === currentPath;
  return `<a${className ? ` class="${className}"` : ""} href="${href}"${active ? ' aria-current="page"' : ""}>${label}</a>`;
};

const dropdown = (id, label, links, currentPath) => {
  const active = links.some(([, href]) => normalizePath(href) === currentPath);
  const items = links.map(([text, href]) => navLink([text.replace(/&/g, "&amp;"), href], currentPath)).join("");
  return `<div class="nav-item has-menu${active ? " is-current" : ""}"><button class="nav-trigger" type="button" aria-expanded="false" aria-controls="${id}" data-submenu-toggle>${label}<span class="dropdown-indicator" aria-hidden="true"></span></button><div class="nav-menu" id="${id}">${items}</div></div>`;
};

export function renderSiteHeader(pathname = "/") {
  const currentPath = normalizePath(pathname);
  const isHome = currentPath === "/";
  const aboutActive = aboutLinks.some(([, href]) => normalizePath(href) === currentPath);
  // On a ventilation page the estimate button keeps that service; elsewhere it opens the plain form.
  const ventilationService = ventilationServiceForPath(currentPath);
  const estimateHref = ventilationService ? ventilationEstimateHref(ventilationService.slug) : pageEstimateHref(pathname);
  const serviceNav = serviceLinks
    .map((link) => navLink(link, currentPath) + (link[1] === "/services/ductwork" ? dropdown("ventilation-menu", "Ventilation", ventilationLinks, currentPath) : ""))
    .join("");

  return `<header class="site-header${isHome ? "" : " header-solid"}" data-header>
    <div class="site-header-shell">
      <a class="brand" href="/" aria-label="Apex Service Group home"><img class="brand-symbol" src="/assets/apex-icon-header-84.webp" width="84" height="84" alt="" aria-hidden="true" /><span class="brand-text"><strong>APEX</strong><small>Service Group LLC</small></span></a>
      <button class="nav-toggle" type="button" aria-label="Open navigation" aria-expanded="false" aria-controls="site-nav" data-nav-toggle><span></span><span></span><span></span></button>
      <nav class="site-nav" id="site-nav" aria-label="Primary navigation" data-nav>
        <div class="nav-service-links">${serviceNav}</div>
        <div class="nav-item has-menu${aboutActive ? " is-current" : ""}">
          <button class="nav-trigger" type="button" aria-expanded="false" aria-controls="about-menu" data-submenu-toggle>About<span class="dropdown-indicator" aria-hidden="true"></span></button>
          <div class="nav-menu" id="about-menu" aria-label="About Apex Service Group">${aboutLinks.map((link) => navLink(link, currentPath)).join("")}</div>
        </div>
        <div class="nav-actions">
          <a class="estimate-cta" href="${estimateHref}" data-cta-location="header">Get Free Estimate</a>
          <a class="header-cta" href="tel:+12532821126">Call (253) 282-1126</a>
        </div>
      </nav>
    </div>
    </header>`;
}

const mobileCtaExcludedPaths = new Set(["/admin", "/get-estimate", "/thank-you", "/yard"]);
const mobileCtaExcludedPrefixes = ["/instant-estimate/", "/landing/"];

export function shouldRenderMobileCtaBar(pathname = "/") {
  const currentPath = normalizePath(pathname);
  if (mobileCtaExcludedPaths.has(currentPath)) return false;
  return !mobileCtaExcludedPrefixes.some((prefix) => currentPath.startsWith(prefix));
}

export function renderMobileCtaBar(pathname = "/") {
  const ventilationService = ventilationServiceForPath(pathname);
  const estimateHref = ventilationService ? ventilationEstimateHref(ventilationService.slug) : pageEstimateHref(pathname);
  return `<nav class="mobile-cta-bar" aria-label="Contact Apex Service Group" data-mobile-cta-bar>
      <a class="mobile-cta-call" href="tel:+12532821126">Call</a>
      <a class="mobile-cta-estimate" href="${estimateHref}" data-cta-location="mobile_bar">Free Estimate</a>
    </nav>`;
}

export const socialProfiles = [
  {
    name: "Facebook",
    href: "https://www.facebook.com/apexgroupwa",
    icon: '<path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21z"/>'
  },
  {
    name: "Instagram",
    href: "https://www.instagram.com/apexgroupwa",
    icon: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.2"/>'
  }
];

// Ad landing pages and instant-estimate flows keep the form as the only exit.
export function shouldRenderFooterSocialLinks(currentPath) {
  return currentPath !== "/admin" && !currentPath.startsWith("/landing/") && !currentPath.startsWith("/instant-estimate");
}

export function renderFooterSocialLinks() {
  const links = socialProfiles
    .map(
      ({ name, href, icon }) =>
        `<a href="${href}" target="_blank" rel="noopener" aria-label="Apex Service Group on ${name}"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">${icon}</svg></a>`
    )
    .join("");
  return `<nav class="footer-social" aria-label="Apex Service Group on social media" data-footer-social>${links}</nav>`;
}

export function pathForHtmlFile(relativePath) {
  const normalized = relativePath.split("\\").join("/");
  if (normalized === "index.html") return "/";
  return `/${normalized.replace(/\.html$/, "")}`;
}
