import fs from "node:fs";
import path from "node:path";
import {
  pathForHtmlFile,
  renderFooterSocialLinks,
  renderMobileCtaBar,
  renderVentilationPlansBlock,
  renderSiteHeader,
  shouldRenderFooterSocialLinks,
  shouldRenderMobileCtaBar
} from "./site-navigation.mjs";
import { renderMetaPixelSnippet, renderPrivacyLink } from "./meta-pixel.mjs";

const root = process.cwd();
const dist = path.join(root, "dist");
const filesToCopy = [
  "assets",
  "admin.html",
  "admin.js",
  "about.html",
  "areas",
  "services",
  "index.html",
  "instant-estimate",
  "instant-estimate.js",
  "mini-split-pricing.js",
  "financing.js",
  "blog.html",
  "blog",
  "get-estimate.html",
  "landing",
  "local-hvac-services.html",
  "rebates-financing.html",
  "projects.html",
  "projects",
  "robots.txt",
  "d91b3f2688ddf0abd3f2f416e0f57ebc.txt",
  "script.js",
  "service-areas.html",
  "reviews.html",
  "sitemap.xml",
  "styles.css",
  "thank-you.html",
  "privacy.html",
  "yard.html",
  "yard.js"
];

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".avif": "image/avif",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8"
};

const googleTagId = "G-F4H11YXLLS";
const googleAdsTagId = "AW-18358155203";
// "Calls from website 60s+": visitors from an ad see a Google forwarding number in place of
// this one, so their calls count in Google Ads. It must match the number as the pages show it.
const googleAdsWebsiteCallLabel = "AW-18358155203/d4snCK2y0bEdEMPv7LFE";
const sitePhoneDisplay = "(253) 282-1126";
// Only the live site reports to GA4, Google Ads and OpenAI Ads. Preview versions on workers.dev
// and local servers send nothing, so test leads never count as conversions.
const liveSiteTest = String.raw`/(^|\.)apexgroupwa\.com$/i.test(location.hostname)`;
const googleTagSnippet = `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${googleTagId}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  if (${liveSiteTest}) {
    gtag('config', '${googleTagId}');
    gtag('config', '${googleAdsTagId}');
    gtag('config', '${googleAdsWebsiteCallLabel}', { 'phone_conversion_number': '${sitePhoneDisplay}' });
  }
</script>
<!-- End Google tag -->`;

// OpenAI Ads Measurement Pixel (data source "Apex Website Pixel"). On the ad's landing page it
// saves the oppref click reference from the URL in its own first-party cookie; the confirmation
// page sends lead_created (see script.js). No user data or advanced matching is configured.
// Console logging only with ?oaiq_debug=1 in the page URL, for checking in Ads Manager.
const openAiPixelId = "FXDQgvBzg9HwYoqXTJBX4s";
// The pixel reads the click reference only from \`oppref\`. Our campaign passes it as
// \`oa_oppref\`, so when only that one is in the URL it is copied to \`oppref\` (same page, no
// reload) before the SDK loads. An existing \`oppref\` is never changed or removed.
const openAiPixelSnippet = `<!-- OpenAI Ads pixel -->
<script>
  try{var oaP=new URLSearchParams(location.search),oaR=oaP.get("oa_oppref");if(oaR&&!oaP.get("oppref")&&!/[{}%]/.test(oaR)){oaP.set("oppref",oaR);history.replaceState(history.state,"",location.pathname+"?"+oaP.toString()+location.hash)}}catch(e){}
  if(${liveSiteTest})!function(w,d,s,u){
    if(w.oaiq)return;
    var q=function(){q.q.push(arguments)};
    q.q=[];
    w.oaiq=q;
    var j=d.createElement(s);
    j.async=1;
    j.src=u;
    var f=d.getElementsByTagName(s)[0];
    f.parentNode.insertBefore(j,f)
  }(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");
  if(window.oaiq)oaiq("init", { pixelId: "${openAiPixelId}", debug: /[?&]oaiq_debug=1(&|$)/.test(location.search) });
</script>
<!-- End OpenAI Ads pixel -->`;

const metaPixelSnippet = (route) => renderMetaPixelSnippet(route, liveSiteTest);

fs.rmSync(dist, { force: true, recursive: true });
fs.mkdirSync(path.join(dist, "server"), { recursive: true });

for (const item of filesToCopy) {
  const sourcePath = path.join(root, item);
  if (fs.existsSync(sourcePath)) {
    fs.cpSync(sourcePath, path.join(dist, item), { recursive: true });
  }
}

const hostingConfigPath = path.join(root, ".openai", "hosting.json");
if (fs.existsSync(hostingConfigPath)) {
  fs.mkdirSync(path.join(dist, ".openai"), { recursive: true });
  fs.copyFileSync(hostingConfigPath, path.join(dist, ".openai", "hosting.json"));
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(fullPath);
    return fullPath;
  });
}

function injectGoogleTagIntoHtml(filePath) {
  let html = fs.readFileSync(filePath, "utf8");
  if (html.includes(`googletagmanager.com/gtag/js?id=${googleTagId}`)) return;

  html = html
    .replace(/<head(\s[^>]*)?>/i, (match) => `${match}\n    ${googleTagSnippet}`);

  fs.writeFileSync(filePath, html);
}

function injectOpenAiPixelIntoHtml(filePath) {
  if (path.basename(filePath) === "admin.html") return;
  let html = fs.readFileSync(filePath, "utf8");
  if (html.includes(`pixelId: "${openAiPixelId}"`)) return;
  // Near the top of <head>, as OpenAI asks, so the click reference is saved before anything else loads.
  html = html.replace(/<head(\s[^>]*)?>/i, (match) => `${match}\n    ${openAiPixelSnippet}`);
  fs.writeFileSync(filePath, html);
}

function injectMetaPixelIntoHtml(filePath) {
  if (path.basename(filePath) === "admin.html") return;
  let html = fs.readFileSync(filePath, "utf8");
  if (html.includes("<!-- Meta Pixel -->")) return;
  const route = pathForHtmlFile(path.relative(dist, filePath));
  html = html.replace(/<\/head>/i, (match) => `    ${metaPixelSnippet(route)}
  ${match}`);
  fs.writeFileSync(filePath, html);
}

// Every public page links to the privacy policy and the "do not share" choice.
function injectPrivacyLink(filePath) {
  if (path.basename(filePath) === "admin.html") return;
  let html = fs.readFileSync(filePath, "utf8");
  if (html.includes("data-footer-privacy")) return;
  html = html.replace(/(<footer class="site-footer"><div>[\s\S]*?)<\/div>/i, (match, details) => `${details}${renderPrivacyLink()}</div>`);
  fs.writeFileSync(filePath, html);
}

function useOptimizedBrowserIcon(filePath) {
  let html = fs.readFileSync(filePath, "utf8");
  html = html.replace(
    /<link\s+rel="icon"(?:\s+type="image\/png")?\s+href="\/assets\/apex-icon\.png"\s*\/>/gi,
    '<link rel="icon" type="image/png" sizes="64x64" href="/assets/apex-favicon-64.png" />'
  );
  fs.writeFileSync(filePath, html);
}

function injectSharedNavigation(filePath) {
  if (path.basename(filePath) === "admin.html") return;
  const relativePath = path.relative(dist, filePath);
  let html = fs.readFileSync(filePath, "utf8");
  html = html.replace(/<header class="site-header[\s\S]*?<\/header>/i, renderSiteHeader(pathForHtmlFile(relativePath)));
  fs.writeFileSync(filePath, html);
}

function injectMobileCtaBar(filePath) {
  if (!shouldRenderMobileCtaBar(pathForHtmlFile(path.relative(dist, filePath)))) return;
  let html = fs.readFileSync(filePath, "utf8");
  if (!html.includes("data-header") || html.includes("data-mobile-cta-bar")) return;
  // Place the bar before script.js so the existing phone and estimate click tracking binds to it.
  const sharedScript = /<script src="\/?script\.js"><\/script>/i;
  if (!sharedScript.test(html)) return;
  html = html.replace(sharedScript, (match) => `${renderMobileCtaBar(pathForHtmlFile(path.relative(dist, filePath)))}\n    ${match}`);
  fs.writeFileSync(filePath, html);
}

function injectFooterSocialLinks(filePath) {
  if (!shouldRenderFooterSocialLinks(pathForHtmlFile(path.relative(dist, filePath)))) return;
  let html = fs.readFileSync(filePath, "utf8");
  if (html.includes("data-footer-social")) return;
  // Sit under the business details so the footer keeps its two columns.
  html = html.replace(/(<footer class="site-footer"><div>[\s\S]*?)<\/div>/i, (match, details) => `${details}${renderFooterSocialLinks()}</div>`);
  fs.writeFileSync(filePath, html);
}

function injectServiceDiscoveryLinks(filePath) {
  const route = pathForHtmlFile(path.relative(dist, filePath));
  if (route === "/services/mini-splits" || route === "/services/heat-pumps") return;
  const primaryServices = new Set([
    "/services/heat-pumps",
    "/services/mini-splits",
    "/services/air-conditioning",
    "/services/furnaces",
    "/services/ductwork",
    "/services/repair-maintenance"
  ]);
  if (!primaryServices.has(route)) return;

  let html = fs.readFileSync(filePath, "utf8");
  const section = `<section class="service-discovery" aria-labelledby="service-discovery-title"><div><p class="eyebrow">Plan with confidence</p><h2 id="service-discovery-title">Learn more about Apex before requesting an estimate.</h2></div><nav aria-label="Related Apex resources"><a href="/projects">Project portfolio</a><a href="/reviews">Customer reviews</a><a href="/about">About Apex</a><a href="/blog">HVAC guidance</a><a href="/service-areas">Service areas</a></nav></section>`;
  html = html.replace(/<\/main>/i, `${section}</main>`);
  fs.writeFileSync(filePath, html);
}

function connectServiceEstimateButtons(filePath) {
  const route = pathForHtmlFile(path.relative(dist, filePath));
  if (!route.startsWith("/services/")) return;

  const serviceByRoute = {
    "/services/heat-pumps": "Heat pump installation",
    "/services/mini-splits": "Mini-split installation",
    "/services/air-conditioning": "AC service",
    "/services/cooling": "AC service",
    "/services/furnaces": "Furnace service",
    "/services/heating": "Furnace service",
    "/services/ductwork": "Ductwork",
    "/services/repair-maintenance": "Repair and maintenance",
    "/services/service": "Repair and maintenance"
  };
  const service = serviceByRoute[route] || "Other HVAC service";
  const estimateUrl = `/get-estimate?service=${encodeURIComponent(service)}`;
  let html = fs.readFileSync(filePath, "utf8");
  html = html.replace(/href="\/\#contact"/g, `href="${estimateUrl}"`);
  fs.writeFileSync(filePath, html);
}

// Ventilation pages mark where the shared plans block goes; the marker's "alt" keeps the section stripes.
function injectVentilationPlansBlock(filePath) {
  let html = fs.readFileSync(filePath, "utf8");
  const marker = /<!-- VENTILATION_PLANS_BLOCK( alt)? -->/;
  const match = html.match(marker);
  if (!match) return;
  const block = renderVentilationPlansBlock(pathForHtmlFile(path.relative(dist, filePath)), { alt: Boolean(match[1]) });
  if (!block) throw new Error(`${filePath}: VENTILATION_PLANS_BLOCK on a page that is not a ventilation service`);
  fs.writeFileSync(filePath, html.replace(marker, block));
}

function markSharedServiceHero(filePath) {
  const route = pathForHtmlFile(path.relative(dist, filePath));
  if (!route.startsWith("/services/")) return;

  let html = fs.readFileSync(filePath, "utf8");
  html = html.replace(/<section class="page-hero(\s|\")/i, '<section class="page-hero service-page-hero$1');
  fs.writeFileSync(filePath, html);
}

// Estimate buttons pass area/service/offer after "#" so search engines see one /get-estimate URL,
// not hundreds of ?area=...&service=... variants. script.js reads both forms.
function useHashForEstimateLinks(filePath) {
  let html = fs.readFileSync(filePath, "utf8");
  const next = html.replace(/href="\/get-estimate\?/g, 'href="/get-estimate#');
  if (next !== html) fs.writeFileSync(filePath, next);
}

for (const filePath of listFiles(dist)) {
  if (path.extname(filePath) === ".html") {
    useOptimizedBrowserIcon(filePath);
    injectSharedNavigation(filePath);
    injectVentilationPlansBlock(filePath);
    markSharedServiceHero(filePath);
    connectServiceEstimateButtons(filePath);
    injectServiceDiscoveryLinks(filePath);
    injectMobileCtaBar(filePath);
    injectFooterSocialLinks(filePath);
    injectPrivacyLink(filePath);
    injectGoogleTagIntoHtml(filePath);
    injectOpenAiPixelIntoHtml(filePath);
    injectMetaPixelIntoHtml(filePath);
    useHashForEstimateLinks(filePath);
  }
}

const assets = {};
for (const filePath of listFiles(dist)) {
  if (filePath.includes(`${path.sep}server${path.sep}`) || filePath.includes(`${path.sep}.openai${path.sep}`)) continue;
  const route = `/${path.relative(dist, filePath).split(path.sep).join("/")}`;
  const extension = path.extname(filePath);
  const contentType = mimeTypes[extension] || "application/octet-stream";
  const isText = /^(text\/|application\/(json|xml)|text\/javascript)/.test(contentType);
  assets[route] = {
    body: fs.readFileSync(filePath).toString(isText ? "utf8" : "base64"),
    contentType,
    encoding: isText ? "text" : "base64"
  };
}

const worker = `const ASSETS = ${JSON.stringify(assets)};

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function findAsset(pathname) {
  if (pathname === "/") return ASSETS["/index.html"];
  if (ASSETS[pathname]) return ASSETS[pathname];
  if (!pathname.includes(".") && ASSETS[pathname + ".html"]) return ASSETS[pathname + ".html"];
  if (pathname.endsWith("/") && ASSETS[pathname + "index.html"]) return ASSETS[pathname + "index.html"];
  return null;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const legacyAreaSlugs = new Set(["auburn", "bellevue", "black-diamond", "bonney-lake", "bothell", "burien", "covington", "des-moines", "dupont", "edgewood", "enumclaw", "federal-way", "fife", "gig-harbor", "issaquah", "kent", "kirkland", "lacey", "lakewood", "maple-valley", "mercer-island", "milton", "newcastle", "normandy-park", "olympia", "parkland", "puyallup", "redmond", "renton", "rochester", "sammamish", "seatac", "seattle", "south-seattle", "spanaway", "sumner", "tacoma", "tukwila", "tumwater", "university-place", "west-seattle", "yelm"]);
    const legacyServiceSlugs = { "heat pump installation": "heat-pump-installation", "mini-split installation": "mini-split-installation", "furnace repair or replacement": "furnace-repair-replacement", "ac repair or installation": "ac-repair-installation", ductwork: "ductwork", maintenance: "repair-maintenance", "repair and maintenance": "repair-maintenance" };
    const legacyArea = url.pathname === "/" ? url.searchParams.get("area")?.trim() : null;

    if (legacyArea) {
      const areaSlug = legacyArea.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const legacyService = url.searchParams.get("service")?.trim();
      const serviceSlug = legacyServiceSlugs[legacyService?.toLowerCase()];
      if (legacyAreaSlugs.has(areaSlug) && serviceSlug) {
        url.pathname = "/areas/" + areaSlug + "-" + serviceSlug;
        url.search = "";
      } else if (!legacyService) {
        url.pathname = "/service-areas";
        url.search = "";
      } else {
        url.pathname = "/get-estimate";
      }
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname.endsWith(".html")) {
      url.pathname = url.pathname.slice(0, -5) || "/";
      return Response.redirect(url.toString(), 301);
    }

    const asset = findAsset(decodeURIComponent(url.pathname));

    if (!asset) {
      return new Response("Not found", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }

    const body = asset.encoding === "base64" ? decodeBase64(asset.body) : asset.body;
    const isHtml = asset.contentType.startsWith("text/html");

    return new Response(body, {
      headers: {
        "Cache-Control": isHtml ? "no-cache" : "public, max-age=31536000, immutable",
        "Content-Type": asset.contentType
      }
    });
  }
};
`;

fs.writeFileSync(path.join(dist, "server", "index.js"), worker);

// Cloudflare runs worker.js with ASSETS, not the standalone generated worker.
fs.writeFileSync(path.join(dist, ".assetsignore"), "/server/\n");
