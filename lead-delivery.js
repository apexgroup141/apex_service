// Lead persistence, Telegram delivery with retries, and ad-click attribution.
// A lead is saved once; its Telegram notification is retried from the saved
// copy until delivered, so a Telegram outage never loses or duplicates a lead.

import { buttonsOn, newLeadKeyboard, saveMessageId } from "./telegram-crm.js";

export const ATTRIBUTION_MAX_AGE_DAYS = 30;
export const MAX_NOTIFY_ATTEMPTS = 10;
const RETRY_BATCH_SIZE = 10;
const CLAIM_MS = 5 * 60 * 1000;
const FIRST_RETRY_DELAY_MS = 2 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;
const TELEGRAM_TIMEOUT_MS = 8000;

const text = (value, maxLength) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const CLICK_ID_PATTERN = /^[A-Za-z0-9_-]{8,256}$/;
const OPPREF_PATTERN = /^[A-Za-z0-9._~=+\/-]{4,512}$/;
const LP_VARIANT_PATTERN = /^[a-z]{2,5}-[a-z]{3,12}$/;
const SUBMISSION_ID_PATTERN = /^[A-Za-z0-9-]{16,64}$/;

export const APEX_OFFER_VALUES = Object.freeze(["standard", "efficient", "urgent", "compare"]);

export const EMPTY_ATTRIBUTION = Object.freeze({
  gclid: null,
  gbraid: null,
  wbraid: null,
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  utm_content: null,
  utm_term: null,
  apex_offer: null,
  oppref: null,
  oa_oppref: null,
  lp_variant: null,
  attributed_at: null
});

export const cleanSubmissionId = (value) => {
  const id = text(value, 64);
  return SUBMISSION_ID_PATTERN.test(id) ? id : "";
};

export const sanitizeAttribution = (raw, now = Date.now()) => {
  if (!raw || typeof raw !== "object") return { ...EMPTY_ATTRIBUTION };

  const attributedAt = Date.parse(raw.attributed_at);
  const maxAgeMs = ATTRIBUTION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(attributedAt) || attributedAt > now + 5 * 60 * 1000 || now - attributedAt > maxAgeMs) {
    return { ...EMPTY_ATTRIBUTION };
  }

  const clickId = (value) => {
    const id = text(value, 256);
    return CLICK_ID_PATTERN.test(id) ? id : null;
  };
  const utm = (value) => text(value, 150) || null;
  // The OpenAI reference format is not documented, so accept URL-safe characters only, without
  // an unexpanded "{oppref}" placeholder.
  const openAiRef = (value) => {
    if (String(value ?? "").length > 512) return null;
    const ref = text(value, 512);
    return OPPREF_PATTERN.test(ref) ? ref : null;
  };
  const variant = text(raw.lp_variant, 20).toLowerCase();

  const attribution = {
    gclid: clickId(raw.gclid),
    gbraid: clickId(raw.gbraid),
    wbraid: clickId(raw.wbraid),
    utm_source: utm(raw.utm_source),
    utm_medium: utm(raw.utm_medium),
    utm_campaign: utm(raw.utm_campaign),
    utm_content: utm(raw.utm_content),
    utm_term: utm(raw.utm_term),
    // The Meta ad's furnace-page variant (furnace-offers.js), from the approved list only.
    apex_offer: APEX_OFFER_VALUES.includes(text(raw.apex_offer, 20).toLowerCase()) ? text(raw.apex_offer, 20).toLowerCase() : null,
    // OpenAI ads click reference: `oppref` as OpenAI appends it, `oa_oppref` as our campaign copies it.
    oppref: openAiRef(raw.oppref),
    oa_oppref: openAiRef(raw.oa_oppref),
    lp_variant: LP_VARIANT_PATTERN.test(variant) ? variant : null,
    attributed_at: null
  };
  const hasAny = Object.values(attribution).some(Boolean);
  attribution.attributed_at = hasAny ? new Date(attributedAt).toISOString() : null;
  return attribution;
};

// Paid ChatGPT traffic: the campaign's own tags (utm_source=chatgpt + utm_medium=cpc) or an
// OpenAI ads click reference. Organic ChatGPT links carry utm_source=chatgpt.com and no medium.
export const isChatGptAds = (attribution) => Boolean(
  attribution && (
    (String(attribution.utm_source || "").toLowerCase() === "chatgpt" && String(attribution.utm_medium || "").toLowerCase() === "cpc") ||
    attribution.oppref || attribution.oa_oppref
  )
);

// The advertising channel, kept apart from the form type (lead_source) and the service.
export const marketingSource = (attribution) => {
  if (!attribution) return "";
  if (isChatGptAds(attribution)) return "ChatGPT Ads";
  if (attribution.gclid || attribution.gbraid || attribution.wbraid) return "Google Ads";
  return "";
};

export const describeAttribution = (attribution) => {
  if (!attribution) return "";
  if (isChatGptAds(attribution)) return "ChatGPT Ads";
  if (attribution.gclid || attribution.gbraid || attribution.wbraid) {
    return attribution.lp_variant ? `Google Ads click (${attribution.lp_variant})` : "Google Ads click";
  }
  if (attribution.utm_source) {
    return [attribution.utm_source, attribution.utm_medium, attribution.utm_campaign].filter(Boolean).join(" / ");
  }
  return "";
};

// Meta tags its own clicks with several source names; the owner sees one name.
const SOURCE_NAMES = { meta: "Meta", facebook: "Meta", fb: "Meta", instagram: "Meta", ig: "Meta", google: "Google", bing: "Bing" };
const sourceName = (value) => SOURCE_NAMES[String(value || "").toLowerCase()] || String(value || "");

export const FURNACE_TYPE_LABELS = Object.freeze({ 80: "80% AFUE", 96: "96% AFUE", unsure: "furnace not chosen yet (help me choose)" });

// Short summary at the top of the owner's notification: urgency, the furnace picked on the form,
// the ad it came from and whether a quote came with it. Never sent to an ad platform.
export const leadSummaryLines = (lead) => {
  const attribution = lead.attribution || {};
  const furnace = lead.service === "Furnace service";
  const lines = [];
  if (lead.urgent) lines.push("URGENT • NO HEAT");
  if (furnace) lines.push(FURNACE_TYPE_LABELS[lead.furnaceType] ? `Furnace replacement • ${FURNACE_TYPE_LABELS[lead.furnaceType]}` : "Furnace service • furnace type not given");
  const tagged = attribution.utm_source && !isChatGptAds(attribution) && !(attribution.gclid || attribution.gbraid || attribution.wbraid);
  if (tagged) {
    lines.push(`Source: ${[sourceName(attribution.utm_source), attribution.utm_medium].filter(Boolean).join(" / ")}`);
    if (attribution.utm_campaign) lines.push(`Campaign: ${attribution.utm_campaign}`);
    if (attribution.utm_content) lines.push(`Ad: ${attribution.utm_content}`);
    if (attribution.utm_term) lines.push(`Term: ${attribution.utm_term}`);
  }
  if (attribution.apex_offer) lines.push(`Ad page version: ${attribution.apex_offer}`);
  if (furnace || lead.quoteCompare || lead.quoteFiles) {
    lines.push(`Quote attached: ${lead.quoteFiles ? `Yes (${lead.quoteFiles} file${lead.quoteFiles === 1 ? "" : "s"})` : "No"}`);
  }
  if (lead.quoteCompare) lines.push("Asked to compare another company's quote: Yes");
  return lines;
};

// The same facts in the saved message (one line), so the admin page and D1 keep them too.
export const leadSummaryText = (lead) => {
  const lines = leadSummaryLines({ ...lead, urgent: false });
  return lines.length ? `[${lines.join(" | ")}]` : "";
};

const retryDelayMs = (attempts) => Math.min(FIRST_RETRY_DELAY_MS * 2 ** Math.max(attempts - 1, 0), MAX_RETRY_DELAY_MS);

const isMissingColumnError = (error) => /no such column|has no column named/i.test(String(error?.message || error));
const isUniqueError = (error) => /UNIQUE constraint failed/i.test(String(error?.message || error));

export const findLeadBySubmissionId = async (env, submissionId) => {
  if (!env.DB || !submissionId) return null;
  try {
    return await env.DB.prepare("SELECT id, notify_status FROM leads WHERE submission_id = ?").bind(submissionId).first();
  } catch (error) {
    if (isMissingColumnError(error)) return null;
    throw error;
  }
};

// A lead that looks like spam is saved with notify_status 'held': the retry queue skips it,
// notify_last_error says why, and the admin page can still send it to Telegram.
export const HELD_STATUS = "held";
export const heldNote = (reasons) => text(`Possible spam, not sent to Telegram: ${reasons}`, 300);

// Ad labels in their own columns (migration 0008) for the Apex Estimates app. Best effort: a
// failure here (for example before the migration) never stops the lead or its notification.
const saveAdLabels = async (env, id, attribution) => {
  if (!id || !(attribution.utm_content || attribution.utm_term || attribution.apex_offer)) return;
  try {
    await env.DB.prepare("UPDATE leads SET utm_content = ?, utm_term = ?, apex_offer = ? WHERE id = ?")
      .bind(attribution.utm_content || null, attribution.utm_term || null, attribution.apex_offer || null, id)
      .run();
  } catch (error) {
    if (!isMissingColumnError(error)) console.error("Saving ad labels failed", error);
  }
};

// Returns { id, tracked } where tracked means the notification queue columns exist,
// or { duplicate: true } when the same submission was already stored.
// row.heldReasons (text) saves the lead as held instead of queueing its notification.
export const insertLead = async (env, row, notificationText) => {
  const now = row.createdAt;
  const attribution = row.attribution || EMPTY_ATTRIBUTION;
  const held = Boolean(row.heldReasons);
  const values = [
    row.name, row.email, row.phone, row.area, row.service, row.message,
    row.page, row.userAgent, row.ip, now
  ];

  try {
    const result = await env.DB.prepare(
      `INSERT INTO leads (name, email, phone, area, service, message, page, user_agent, ip, created_at,
         submission_id, notify_status, notify_attempts, notify_next_at, notify_last_error, notify_payload,
         gclid, gbraid, wbraid, utm_source, utm_medium, utm_campaign, lp_variant, attributed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        ...values,
        row.submissionId || null,
        held ? HELD_STATUS : "pending",
        held ? null : new Date(Date.parse(now) + FIRST_RETRY_DELAY_MS).toISOString(),
        held ? heldNote(row.heldReasons) : null,
        notificationText,
        attribution.gclid, attribution.gbraid, attribution.wbraid,
        attribution.utm_source, attribution.utm_medium, attribution.utm_campaign,
        attribution.lp_variant, attribution.attributed_at
      )
      .run();
    const id = result?.meta?.last_row_id ?? (await findLeadBySubmissionId(env, row.submissionId))?.id ?? null;
    await saveAdLabels(env, id, attribution);
    return { id, tracked: true };
  } catch (error) {
    if (row.submissionId && isUniqueError(error)) return { duplicate: true };
    if (!isMissingColumnError(error)) throw error;
  }

  // Migration 0005 not applied yet: keep saving leads exactly as before; a held lead is
  // marked in its message.
  if (held) values[5] = `[${heldNote(row.heldReasons)}] ${row.message || ""}`.trim();
  const result = await env.DB.prepare(
    `INSERT INTO leads (name, email, phone, area, service, message, page, user_agent, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(...values)
    .run();
  return { id: result?.meta?.last_row_id ?? null, tracked: false };
};

// With a leadId the message gets the request's buttons (when they are switched on) and its message id is
// kept for the app. A request is never lost over its buttons: if Telegram refuses them, the plain text goes.
export const sendTelegramMessage = async (env, message, { leadId = null } = {}) => {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error("Telegram environment variables are missing");
  }

  const send = (extra) => {
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: message,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...extra
      })
    };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      options.signal = AbortSignal.timeout(TELEGRAM_TIMEOUT_MS);
    }
    return fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, options);
  };

  const buttons = leadId ? await buttonsOn(env) : false;
  let response = await send(buttons ? { reply_markup: newLeadKeyboard(leadId) } : {});
  if (buttons && response.status === 400) response = await send({});
  if (!response.ok) {
    throw new Error(`Telegram request failed with ${response.status}`);
  }
  if (leadId) {
    const data = await response.json().catch(() => null);
    await saveMessageId(env, leadId, data?.result?.message_id);
  }
};

// Never includes the bot token: errors carry only the HTTP status or the error name.
const describeError = (error) => text(error?.name === "TimeoutError" ? "Telegram request timed out" : error?.message || error, 300);

export const recordNotificationResult = async (env, id, { ok, error, attempts }) => {
  if (!env.DB || id == null) return;
  const now = new Date();
  try {
    if (ok) {
      await env.DB.prepare(
        `UPDATE leads SET notify_status = 'sent', notify_attempts = ?, notify_sent_at = ?, notify_next_at = NULL, notify_last_error = NULL
         WHERE id = ?`
      ).bind(attempts, now.toISOString(), id).run();
      return;
    }
    const failed = attempts >= MAX_NOTIFY_ATTEMPTS;
    await env.DB.prepare(
      `UPDATE leads SET notify_status = ?, notify_attempts = ?, notify_next_at = ?, notify_last_error = ?
       WHERE id = ?`
    ).bind(
      failed ? "failed" : "pending",
      attempts,
      failed ? null : new Date(now.getTime() + retryDelayMs(attempts)).toISOString(),
      describeError(error),
      id
    ).run();
  } catch (dbError) {
    console.error("Could not record lead notification status", dbError);
  }
};

const delayedNotice = (attempts) =>
  `<i>Delayed delivery: Telegram was unavailable, this lead was saved and is being resent (attempt ${attempts}).</i>\n\n`;

// Called from the cron trigger. Claims each due row before sending so that
// overlapping runs cannot send the same notification twice.
export const retryPendingNotifications = async (env, { now = new Date() } = {}) => {
  if (!env.DB) return { sent: 0, failed: 0, skipped: 0 };
  const nowIso = now.toISOString();
  let rows;
  try {
    const query = env.DB.prepare(
      `SELECT id, notify_payload, notify_attempts FROM leads
       WHERE notify_status IN ('pending', 'sending') AND notify_next_at <= ? AND notify_payload IS NOT NULL
       ORDER BY id LIMIT ?`
    ).bind(nowIso, RETRY_BATCH_SIZE);
    rows = (await query.all()).results || [];
  } catch (error) {
    if (isMissingColumnError(error)) return { sent: 0, failed: 0, skipped: 0 };
    throw error;
  }

  const summary = { sent: 0, failed: 0, skipped: 0 };
  for (const row of rows) {
    // A 'sending' row whose claim expired belongs to a run that died mid-send.
    const claim = await env.DB.prepare(
      `UPDATE leads SET notify_status = 'sending', notify_next_at = ?
       WHERE id = ? AND notify_status IN ('pending', 'sending') AND notify_next_at <= ?`
    ).bind(new Date(now.getTime() + CLAIM_MS).toISOString(), row.id, nowIso).run();
    if (Number(claim?.meta?.changes || 0) !== 1) {
      summary.skipped += 1;
      continue;
    }

    const attempts = Number(row.notify_attempts || 0) + 1;
    try {
      await sendTelegramMessage(env, delayedNotice(attempts) + row.notify_payload, { leadId: row.id });
      await recordNotificationResult(env, row.id, { ok: true, attempts });
      summary.sent += 1;
    } catch (error) {
      console.error(`Lead ${row.id} notification retry failed`, describeError(error));
      await recordNotificationResult(env, row.id, { ok: false, error, attempts });
      summary.failed += 1;
    }
  }
  return summary;
};

// Manual retry from the admin page, including notifications that gave up.
export const requeueNotification = async (env, id) => {
  const result = await env.DB.prepare(
    `UPDATE leads SET notify_status = 'pending', notify_attempts = 0, notify_next_at = ?
     WHERE id = ? AND notify_status IN ('pending', 'failed') AND notify_payload IS NOT NULL`
  ).bind(new Date().toISOString(), id).run();
  return Number(result?.meta?.changes || 0) === 1;
};

// "Not spam" on the admin page: sends a held lead's saved notification to Telegram now.
// Returns { released: false } when the lead is not held, else { released: true, sent }.
// A failed send leaves the lead in the normal retry queue.
export const releaseHeldLead = async (env, id) => {
  const claim = await env.DB.prepare(
    `UPDATE leads SET notify_status = 'sending', notify_attempts = 0, notify_next_at = ?, notify_last_error = NULL
     WHERE id = ? AND notify_status = 'held' AND notify_payload IS NOT NULL`
  ).bind(new Date(Date.now() + CLAIM_MS).toISOString(), id).run();
  if (Number(claim?.meta?.changes || 0) !== 1) return { released: false };

  const row = await env.DB.prepare("SELECT notify_payload FROM leads WHERE id = ?").bind(id).first();
  try {
    await sendTelegramMessage(env, `<i>Sent from the admin page: the spam check had held this request.</i>\n\n${row.notify_payload}`, { leadId: id });
    await recordNotificationResult(env, id, { ok: true, attempts: 1 });
    return { released: true, sent: true };
  } catch (error) {
    await recordNotificationResult(env, id, { ok: false, error, attempts: 1 });
    return { released: true, sent: false };
  }
};

export const loadNotificationStats = async (env) => {
  if (!env.DB) return null;
  try {
    const result = await env.DB.prepare(
      `SELECT notify_status AS status, COUNT(*) AS total FROM leads
       WHERE notify_status IN ('pending', 'sending', 'failed', 'held') GROUP BY notify_status`
    ).all();
    const stats = { pending: 0, failed: 0, held: 0 };
    for (const row of result.results || []) {
      if (row.status === "failed") stats.failed += Number(row.total || 0);
      else if (row.status === "held") stats.held += Number(row.total || 0);
      else stats.pending += Number(row.total || 0);
    }
    return stats;
  } catch (error) {
    if (isMissingColumnError(error)) return null;
    throw error;
  }
};

// Approximate visitor location from Cloudflare's IP lookup (request.cf). No outside service.
// On mobile data the city can be a carrier hub, so it is shown as approximate.
export const requestGeo = (request) => {
  const cf = request?.cf || {};
  return {
    city: text(cf.city, 80) || null,
    region: text(cf.region, 80) || null,
    postal: text(cf.postalCode, 20) || null
  };
};

export const geoLabel = (geo) => {
  if (!geo) return "";
  const place = [geo.city, geo.region].filter(Boolean).join(", ");
  return [place, geo.postal].filter(Boolean).join(" ");
};

// Best effort: fills geo_city/geo_region/geo_postal on a saved row. Does nothing before
// migration 0006 is applied, so saving a lead or a call click never fails because of it.
export const saveRowGeo = async (env, table, id, geo) => {
  if (!env?.DB || !id || !geo || !(geo.city || geo.region || geo.postal)) return false;
  if (table !== "leads" && table !== "call_clicks") return false;
  try {
    await env.DB.prepare(`UPDATE ${table} SET geo_city = ?, geo_region = ?, geo_postal = ? WHERE id = ?`)
      .bind(geo.city, geo.region, geo.postal, id)
      .run();
    return true;
  } catch (error) {
    if (!isMissingColumnError(error)) console.error(`Could not save ${table} geo`, error);
    return false;
  }
};
