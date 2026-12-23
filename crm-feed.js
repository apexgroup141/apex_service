// Private feed for the Apex Estimates app (app.apexgroupwa.com), reached only through a
// Cloudflare service binding: the app calls https://crm-feed.internal/..., a host name the public
// internet can never route to this worker. Read-only, except for a lead's result (outcome),
// which the app sets when a lead gets an estimate, is sold or is lost, and for releasing a lead
// the spam check held, when the owner decides in the app that it is a real request, and for the
// Telegram buttons (telegram-crm.js: the app has no bot token of its own).
// Never returns IP addresses, browser details or the Telegram notification text.

import { normalizeLeadOutcome } from "./lead-outcomes.js";
import { handleTelegramFeed } from "./telegram-crm.js";

export const CRM_FEED_HOST = "crm-feed.internal";
const MAX_LIMIT = 200;

const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

const columnsOf = async (env) => {
  const result = await env.DB.prepare("PRAGMA table_info(leads)").all();
  return new Set((result.results || []).map((row) => row.name));
};

// Older leads kept the ad labels only in the notification text. Only these labelled lines are read.
export const legacyLabels = (payload) => {
  const text = String(payload || "").replace(/<\/?b>/g, "");
  const line = (name) => text.match(new RegExp(`(?:^|\\n)${name}: ([^\\n]{1,150})`))?.[1]?.trim() || null;
  const offer = line("Ad page version");
  return { utm_content: line("Ad"), utm_term: line("Term"), apex_offer: offer && /^[a-z]{2,20}$/.test(offer) ? offer : null };
};

const OPTIONAL = ["email", "submission_id", "notify_status", "gclid", "gbraid", "wbraid", "utm_source", "utm_medium",
  "utm_campaign", "utm_content", "utm_term", "apex_offer", "lp_variant", "attributed_at", "notify_payload",
  "outcome", "outcome_estimate_at", "outcome_sold_at", "outcome_sold_value", "outcome_updated_at", "outcome_source", "notify_last_error", "tg_message_id"];

// Why the spam check held a lead ("fast; link (score 5)"), without the note around it.
const heldReason = (row) => (row.notify_status === "held" && row.notify_last_error
  ? String(row.notify_last_error).replace(/^Possible spam, not sent to Telegram:\s*/, "").slice(0, 200) : null);

export const toFeedLead = (row) => {
  const legacy = row.utm_content || row.apex_offer ? {} : legacyLabels(row.notify_payload);
  return {
    id: row.id,
    created_at: row.created_at,
    name: row.name || "",
    phone: row.phone || "",
    email: row.email || "",
    area: row.area || "",
    service: row.service || "",
    message: row.message || "",
    page: row.page || "",
    // Held by the spam check and not released yet: the app waits for a decision.
    held: row.notify_status === "held",
    held_reason: heldReason(row),
    attribution: {
      utm_source: row.utm_source || null,
      utm_medium: row.utm_medium || null,
      utm_campaign: row.utm_campaign || null,
      utm_content: row.utm_content || legacy.utm_content || null,
      utm_term: row.utm_term || legacy.utm_term || null,
      apex_offer: row.apex_offer || legacy.apex_offer || null,
      lp_variant: row.lp_variant || null,
      gclid: row.gclid || null,
      gbraid: row.gbraid || null,
      wbraid: row.wbraid || null,
      attributed_at: row.attributed_at || null
    },
    tg_message_id: row.tg_message_id || null,
    outcome: row.outcome || null,
    outcome_estimate_at: row.outcome_estimate_at || null,
    outcome_sold_at: row.outcome_sold_at || null,
    outcome_sold_value: row.outcome_sold_value ?? null,
    outcome_updated_at: row.outcome_updated_at || null,
    outcome_source: row.outcome_source || null
  };
};

const selectList = (cols) => ["id", "name", "phone", "area", "service", "message", "page", "created_at",
  ...OPTIONAL.filter((c) => cols.has(c))].join(", ");

// GET /leads?after=<id>&ids=<id,id>&limit=<n>: leads with a higher id, plus the listed ids
// (leads the app is still waiting on). `missing` lists asked ids that no longer exist.
const listLeads = async (env, url) => {
  const cols = await columnsOf(env);
  const after = Math.max(Number.parseInt(url.searchParams.get("after"), 10) || 0, 0);
  const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get("limit"), 10) || 100, 1), MAX_LIMIT);
  const ids = (url.searchParams.get("ids") || "").split(",").map((s) => Number.parseInt(s, 10)).filter((n) => n > 0).slice(0, 200);
  const select = selectList(cols);
  const fresh = await env.DB.prepare(`SELECT ${select} FROM leads WHERE id > ? ORDER BY id LIMIT ?`).bind(after, limit).all();
  let again = [];
  if (ids.length) {
    again = (await env.DB.prepare(`SELECT ${select} FROM leads WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results || [];
  }
  const rows = [...(fresh.results || []), ...again.filter((r) => r.id <= after)];
  const found = new Set(again.map((r) => r.id));
  return reply({
    leads: rows.map(toFeedLead),
    missing: ids.filter((id) => !found.has(id)),
    more: (fresh.results || []).length === limit
  });
};

// GET /outcomes?since=<ISO time>: results changed after that time (for example on the admin page).
const listOutcomes = async (env, url) => {
  const cols = await columnsOf(env);
  if (!cols.has("outcome_updated_at")) return reply({ outcomes: [] });
  const since = url.searchParams.get("since") || "1970-01-01T00:00:00.000Z";
  const source = cols.has("outcome_source") ? ", outcome_source" : "";
  const { results } = await env.DB.prepare(
    `SELECT id, outcome, outcome_estimate_at, outcome_sold_at, outcome_sold_value, outcome_updated_at${source}
     FROM leads WHERE outcome_updated_at > ? ORDER BY outcome_updated_at LIMIT 500`
  ).bind(since).all();
  return reply({ outcomes: results || [] });
};

// POST /outcome { id, outcome, estimateAt, soldAt, soldValue }: the same check as the admin page.
const setOutcome = async (env, request) => {
  const cols = await columnsOf(env);
  if (!cols.has("outcome")) return reply({ error: "Results are not set up in the database yet." }, 503);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid request" }, 400); }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return reply({ error: "Invalid lead id" }, 400);
  let outcome;
  try { outcome = normalizeLeadOutcome(body); } catch (error) { return reply({ error: error.message }, 400); }
  const withSource = cols.has("outcome_source");
  const result = await env.DB.prepare(
    `UPDATE leads SET outcome = ?, outcome_estimate_at = ?, outcome_sold_at = ?, outcome_sold_value = ?,
       outcome_updated_at = ?${withSource ? ", outcome_source = 'crm'" : ""} WHERE id = ?`
  ).bind(outcome.outcome || null, outcome.estimateAt, outcome.soldAt, outcome.soldValue, new Date().toISOString(), id).run();
  if (!result.meta?.changes) return reply({ error: "Lead not found" }, 404);
  return reply({ ok: true, ...outcome });
};

// POST /release { id }: the owner decided in the app that a held lead is a real request. The lead
// stops being held, quietly: the owner has already seen it in the app, so no Telegram message, and
// nothing goes to Meta or Google (the website never reported a held lead to them). The admin page's
// own release button still sends the Telegram message as before.
const releaseLead = async (env, request) => {
  const cols = await columnsOf(env);
  if (!cols.has("notify_status")) return reply({ error: "Spam holds are not set up in the database yet." }, 503);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid request" }, 400); }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return reply({ error: "Invalid lead id" }, 400);
  const result = await env.DB.prepare(
    "UPDATE leads SET notify_status = 'released', notify_next_at = NULL WHERE id = ? AND notify_status = 'held'"
  ).bind(id).run();
  if (result.meta?.changes) return reply({ ok: true, released: true });
  const row = await env.DB.prepare("SELECT notify_status FROM leads WHERE id = ?").bind(id).first();
  if (!row) return reply({ error: "Lead not found" }, 404);
  return reply({ ok: true, released: false }); // already released (here or on the admin page)
};

// Returns a Response for the feed host, or null for every other request.
export const handleCrmFeed = async (request, env) => {
  const url = new URL(request.url);
  if (url.hostname !== CRM_FEED_HOST) return null;
  if (!env.DB) return reply({ error: "Database is not configured" }, 503);
  if (request.method === "GET" && url.pathname === "/leads") return listLeads(env, url);
  if (request.method === "GET" && url.pathname === "/outcomes") return listOutcomes(env, url);
  if (request.method === "POST" && url.pathname === "/outcome") return setOutcome(env, request);
  if (request.method === "POST" && url.pathname === "/release") return releaseLead(env, request);
  const telegram = await handleTelegramFeed(request, env, url);
  if (telegram) return reply(telegram);
  return reply({ error: "Not found" }, 404);
};
