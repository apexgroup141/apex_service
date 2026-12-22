// Meta Pixel + Conversions API (dataset "Apex Website").
//
// The browser pixel (scripts/build.mjs) sends PageView, ViewContent, Contact and Lead. The
// worker sends the same ViewContent, Contact and Lead to the Conversions API with the same
// event_name and event_id, so Meta counts each one once.
//
// Lead is sent by the server only, from worker.js, after a lead was accepted: saved and not
// held as possible spam. The browser endpoint below takes ViewContent and Contact only, so a
// page can never report a Lead on its own.
//
// Nothing the visitor typed is sent: no name, phone, email, address or message. user_data
// holds the IP address, the user agent and Meta's own _fbp / _fbc cookies when they exist.
//
// Server settings (Cloudflare): META_PIXEL_ID (a public var in wrangler.jsonc),
// META_CAPI_ACCESS_TOKEN (secret) and META_TEST_EVENT_CODE (secret, only while testing in
// Events Manager → Test Events; delete it afterwards). Meta does not drop events with a test code:
// they still count for targeting and measurement. So the owner's "TEST APEX" requests go only to a
// separate dataset: META_TEST_PIXEL_ID, META_TEST_ACCESS_TOKEN and, to see them in that dataset's
// Test Events, META_TEST_DATASET_CODE (secrets; none set = nothing is sent).

export const META_PIXEL_ID = "1120638784269299";
export const META_GRAPH_API_VERSION = "v26.0";
export const AD_OPTOUT_COOKIE = "apex_ads_optout";
export const BROWSER_EVENTS = new Set(["ViewContent", "Contact"]);

const LIVE_HOST = /(^|\.)apexgroupwa\.com$/i;
const REQUEST_TIMEOUT_MS = 4000;
const RETRY_DELAY_MS = 600;

// The main service pages, their ad landing pages and the instant estimates. One entry per
// service; content_category says what kind of page it was.
const SERVICES = [
  { match: /mini-split/, name: "Mini-Split Installation" },
  { match: /heat-pump/, name: "Heat Pump Installation" },
  { match: /furnace/, name: "Furnace Repair & Replacement" },
  { match: /air-conditioning|(^|-)ac-/, name: "Air Conditioning" },
  { match: /repair-maintenance|hvac-maintenance/, name: "Repair & Maintenance" },
  { match: /ductwork/, name: "Ductwork" }
];

export const viewContentForPath = (pathname = "") => {
  const path = String(pathname).toLowerCase().replace(/\.html$/, "").replace(/\/+$/, "");
  let category = "";
  let slug = "";
  if (path.startsWith("/services/")) { category = "service_page"; slug = path.slice(10); }
  else if (path.startsWith("/instant-estimate/")) { category = "price_calculator"; slug = path.slice(18); }
  else if (path.startsWith("/landing/")) { category = "service_page"; slug = path.slice(9); }
  if (!category || !slug || slug.includes("/")) return null;
  const service = SERVICES.find((entry) => entry.match.test(slug));
  return service ? { content_name: service.name, content_category: category } : null;
};

export const isLiveHost = (hostname = "") => LIVE_HOST.test(String(hostname));

const parseCookies = (header = "") => Object.fromEntries(String(header).split(";").map((part) => {
  const index = part.indexOf("=");
  if (index < 0) return ["", ""];
  return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
}).filter(([key]) => key));

// Meta's own cookie formats: fb.<subdomain index>.<time>.<random or fbclid>. Anything else is dropped.
const FBP = /^fb\.\d\.\d{10,13}\.\d{5,20}$/;
const FBC = /^fb\.\d\.\d{10,13}\.[A-Za-z0-9_-]{10,500}$/;

// Global Privacy Control, or the "do not share" choice on /privacy.
export const adTrackingOptedOut = (request) => request.headers.get("Sec-GPC") === "1"
  || parseCookies(request.headers.get("Cookie") || "")[AD_OPTOUT_COOKIE] === "1";

export const cleanEventId = (value) => {
  const id = String(value ?? "").trim();
  return /^[A-Za-z0-9_-]{8,100}$/.test(id) ? id : "";
};

// Page address without query or hash: attribution tags stay out of Meta.
const sourceUrl = (value, request) => {
  try {
    const url = new URL(value || request.headers.get("referer") || request.url);
    return isLiveHost(url.hostname) || !isLiveHost(new URL(request.url).hostname) ? `${url.origin}${url.pathname}` : "";
  } catch {
    return "";
  }
};

export const buildServerEvent = ({ eventName, eventId, eventSourceUrl, request, customData, now = Date.now() }) => {
  const cookies = parseCookies(request.headers.get("Cookie") || "");
  const userData = {
    client_ip_address: request.headers.get("CF-Connecting-IP") || undefined,
    client_user_agent: request.headers.get("User-Agent") || undefined,
    fbp: FBP.test(cookies._fbp || "") ? cookies._fbp : undefined,
    fbc: FBC.test(cookies._fbc || "") ? cookies._fbc : undefined
  };
  const event = {
    event_name: eventName,
    event_time: Math.floor(now / 1000),
    event_id: eventId,
    event_source_url: sourceUrl(eventSourceUrl, request) || undefined,
    action_source: "website",
    user_data: Object.fromEntries(Object.entries(userData).filter(([, value]) => value))
  };
  if (customData && Object.keys(customData).length) event.custom_data = customData;
  return Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined));
};

// Live site only. A local or preview worker sends only while META_TEST_EVENT_CODE is set, and
// then every event carries the code (Meta shows it in Test Events, and still counts it).
export const metaConfigured = (env, request) => Boolean(env?.META_PIXEL_ID && env?.META_CAPI_ACCESS_TOKEN)
  && (isLiveHost(new URL(request.url).hostname) || Boolean(env.META_TEST_EVENT_CODE));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Never throws. Retries once on a network error, a timeout, 429 or 5xx, with the same event_id,
// so Meta drops the copy if the first attempt did arrive. The token goes in the request body,
// never in the URL or the log.
export const sendMetaEvents = async (env, events, { fetchImpl = globalThis.fetch, attempts = 2, timeoutMs = REQUEST_TIMEOUT_MS, retryDelayMs = RETRY_DELAY_MS } = {}) => {
  if (!events.length) return { ok: true, skipped: true };
  const pixelId = String(env.META_PIXEL_ID).trim();
  if (!/^\d{5,20}$/.test(pixelId)) {
    console.error("Meta CAPI: META_PIXEL_ID is not a numeric id");
    return { ok: false };
  }
  const body = { data: events, access_token: String(env.META_CAPI_ACCESS_TOKEN).trim() };
  if (env.META_TEST_EVENT_CODE) body.test_event_code = String(env.META_TEST_EVENT_CODE).trim();
  const url = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${pixelId}/events`;
  const names = events.map((event) => `${event.event_name}:${event.event_id}`).join(", ");

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      if (response.ok) return { ok: true, attempt };
      const result = await response.json().catch(() => null);
      const error = result?.error ? `${result.error.code ?? ""} ${result.error.error_subcode ?? ""} ${String(result.error.message || "").slice(0, 200)}`.trim() : "";
      console.error(`Meta CAPI: HTTP ${response.status} for ${names}${error ? ` (${error})` : ""}`);
      if (response.status !== 429 && response.status < 500) return { ok: false, status: response.status };
    } catch (error) {
      console.error(`Meta CAPI: ${error?.name === "AbortError" ? "timeout" : "network error"} for ${names}`);
    } finally {
      clearTimeout(timer);
    }
    if (attempt < attempts) await wait(retryDelayMs);
  }
  return { ok: false };
};

// Runs after the response when the runtime allows it, so Meta never slows a page or a lead.
export const runLater = (ctx, promise) => {
  const safe = Promise.resolve(promise).catch((error) => console.error("Meta CAPI:", error?.message || error));
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(safe);
  return safe;
};

// Lead for an accepted lead. Called by worker.js only, once per new submission.
export const sendLeadEvent = (env, request, ctx, { eventId, page }) => {
  if (!metaConfigured(env, request) || adTrackingOptedOut(request)) return null;
  const id = cleanEventId(eventId) || (globalThis.crypto?.randomUUID?.() ?? "");
  if (!id) return null;
  const event = buildServerEvent({ eventName: "Lead", eventId: id, eventSourceUrl: page, request });
  return runLater(ctx, sendMetaEvents(env, [event]));
};

// Lead for a "TEST APEX" request: only to the separate test dataset, never to the real one.
export const sendTestLeadEvent = (env, request, ctx, { eventId, page }) => {
  const pixelId = String(env?.META_TEST_PIXEL_ID || "").trim();
  const token = String(env?.META_TEST_ACCESS_TOKEN || "").trim();
  if (!pixelId || !token || [META_PIXEL_ID, String(env.META_PIXEL_ID || "").trim()].includes(pixelId)) return null;
  if (adTrackingOptedOut(request)) return null;
  const id = cleanEventId(eventId) || (globalThis.crypto?.randomUUID?.() ?? "");
  if (!id) return null;
  const event = buildServerEvent({ eventName: "Lead", eventId: id, eventSourceUrl: page, request });
  return runLater(ctx, sendMetaEvents({
    META_PIXEL_ID: pixelId, META_CAPI_ACCESS_TOKEN: token, META_TEST_EVENT_CODE: env.META_TEST_DATASET_CODE
  }, [event]));
};

const reply = (status = 204) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

// POST /api/meta-event from script.js: { event_name, event_id, event_source_url, contact_method }.
// The reply is always quick and empty; the visitor's page never waits for Meta.
export const handleMetaEventRequest = async (request, env, ctx) => {
  if (request.method !== "POST") return reply(405);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return reply(403);
  if (Number(request.headers.get("content-length") || 0) > 2000) return reply(413);
  let input;
  try {
    input = JSON.parse((await request.text()).slice(0, 2000));
  } catch {
    return reply(400);
  }
  const eventName = String(input?.event_name || "");
  const eventId = cleanEventId(input?.event_id);
  if (!BROWSER_EVENTS.has(eventName) || !eventId) return reply(400);
  if (!metaConfigured(env, request) || adTrackingOptedOut(request)) return reply();

  let customData = null;
  if (eventName === "ViewContent") {
    let path = "";
    try { path = new URL(input.event_source_url).pathname; } catch { return reply(400); }
    customData = viewContentForPath(path);
    if (!customData) return reply(400);
  } else {
    const method = String(input.contact_method || "");
    customData = ["phone", "email", "sms"].includes(method) ? { contact_method: method } : null;
  }

  const event = buildServerEvent({ eventName, eventId, eventSourceUrl: input.event_source_url, request, customData });
  if (!event.event_source_url) return reply(400);
  runLater(ctx, sendMetaEvents(env, [event]));
  return reply(202);
};
