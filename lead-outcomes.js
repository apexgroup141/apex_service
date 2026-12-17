// What happened to a website lead after it arrived, and the file Google Ads
// needs to learn which ad clicks turned into estimates and sales.
//
// The file is uploaded by hand in Google Ads (Goals > Conversions > Uploads).
// It holds only click IDs, conversion names, times and values: no names,
// phones or emails leave the site.

export const LEAD_OUTCOMES = ["", "estimate", "sold", "lost"];

// Must match the conversion action names in Google Ads exactly.
export const GOOGLE_ADS_CONVERSION_NAMES = {
  estimate: "Offline - Estimate sent",
  sale: "Offline - Sale"
};

// Google keeps click IDs for 90 days; older clicks are rejected.
export const GOOGLE_ADS_CLICK_WINDOW_DAYS = 90;

export const GOOGLE_ADS_TIME_ZONE = "America/Los_Angeles";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const cleanDate = (value) => {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!DATE_RE.test(text)) throw new Error("Dates must look like 2026-12-14.");
  const parsed = new Date(`${text}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw new Error("Dates must be real calendar dates.");
  }
  return text;
};

const cleanValue = (value) => {
  const text = String(value ?? "").replace(/[$,\s]/g, "");
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000) {
    throw new Error("The sale amount must be a number of dollars.");
  }
  return Math.round(number * 100) / 100;
};

// Validates what the admin page sends. Throws with a message the admin can read.
export const normalizeLeadOutcome = (input = {}) => {
  const outcome = String(input.outcome ?? "").trim();
  if (!LEAD_OUTCOMES.includes(outcome)) throw new Error("Unknown result.");

  const estimateAt = cleanDate(input.estimateAt);
  const soldAt = cleanDate(input.soldAt);
  const soldValue = cleanValue(input.soldValue);

  if (outcome === "sold" && !soldAt) throw new Error("Enter the date the job was sold.");
  if (outcome !== "sold" && (soldAt || soldValue !== null)) {
    throw new Error("A sale date or amount only goes with the result 'Sold'.");
  }
  if (estimateAt && soldAt && soldAt < estimateAt) {
    throw new Error("The sale date cannot be before the estimate date.");
  }

  return { outcome, estimateAt, soldAt, soldValue };
};

const pad = (number) => String(number).padStart(2, "0");

// "2026-12-14T03:16:19Z" -> "2026-12-13 19:16:19" in Seattle time.
export const toSeattleTime = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: GOOGLE_ADS_TIME_ZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
};

// A conversion must come after the click. The admin enters a day; use noon that
// day, or one hour after the lead arrived if the lead came in later that day.
export const conversionTime = (day, leadCreatedAt) => {
  const noon = `${day} 12:00:00`;
  const leadTime = toSeattleTime(leadCreatedAt);
  if (!leadTime || leadTime.slice(0, 10) !== day || leadTime < noon) return noon;
  const later = new Date(new Date(leadCreatedAt).getTime() + 60 * 60 * 1000).toISOString();
  return toSeattleTime(later);
};

const csvCell = (value) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// One row per conversion. A sold lead gets an estimate row too, so both
// conversion actions see it.
export const buildGoogleAdsConversionRows = (leads, { now = new Date() } = {}) => {
  const oldest = now.getTime() - GOOGLE_ADS_CLICK_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const rows = [];

  for (const lead of leads) {
    const gclid = String(lead.gclid || "").trim();
    const gbraid = gclid ? "" : String(lead.gbraid || "").trim();
    if (!gclid && !gbraid) continue;

    const created = new Date(lead.created_at).getTime();
    if (!Number.isFinite(created) || created < oldest) continue;

    const outcome = lead.outcome || "";
    const estimateDay = lead.outcome_estimate_at || (outcome === "sold" ? lead.outcome_sold_at : null);
    const base = { leadId: lead.id, gclid, gbraid };

    if (estimateDay && (outcome === "estimate" || outcome === "sold" || outcome === "lost")) {
      rows.push({
        ...base,
        name: GOOGLE_ADS_CONVERSION_NAMES.estimate,
        time: conversionTime(estimateDay, lead.created_at),
        value: "",
        currency: ""
      });
    }

    if (outcome === "sold" && lead.outcome_sold_at) {
      const value = lead.outcome_sold_value;
      rows.push({
        ...base,
        name: GOOGLE_ADS_CONVERSION_NAMES.sale,
        time: conversionTime(lead.outcome_sold_at, lead.created_at),
        value: value === null || value === undefined || value === "" ? "" : Number(value).toFixed(2),
        currency: value === null || value === undefined || value === "" ? "" : "USD"
      });
    }
  }

  return rows;
};

// Google's click-conversion template: a time zone line, then the header.
export const buildGoogleAdsConversionCsv = (rows) => {
  const lines = [
    `Parameters:TimeZone=${GOOGLE_ADS_TIME_ZONE}`,
    "Google Click ID,GBRAID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency"
  ];
  for (const row of rows) {
    lines.push([row.gclid, row.gbraid, row.name, row.time, row.value, row.currency].map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
};
