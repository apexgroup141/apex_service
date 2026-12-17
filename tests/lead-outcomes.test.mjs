import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  GOOGLE_ADS_CONVERSION_NAMES,
  buildGoogleAdsConversionCsv,
  buildGoogleAdsConversionRows,
  conversionTime,
  normalizeLeadOutcome,
  toSeattleTime
} from "../lead-outcomes.js";

const now = new Date("2026-12-16T20:00:00Z");

test("normalizeLeadOutcome accepts the four results and validates dates and amounts", () => {
  assert.deepEqual(normalizeLeadOutcome({ outcome: "" }), { outcome: "", estimateAt: null, soldAt: null, soldValue: null });
  assert.deepEqual(
    normalizeLeadOutcome({ outcome: "sold", estimateAt: "2026-12-13", soldAt: "2026-12-14", soldValue: "$2,500" }),
    { outcome: "sold", estimateAt: "2026-12-13", soldAt: "2026-12-14", soldValue: 2500 }
  );
  assert.throws(() => normalizeLeadOutcome({ outcome: "won" }), /Unknown result/);
  assert.throws(() => normalizeLeadOutcome({ outcome: "sold" }), /date the job was sold/);
  assert.throws(() => normalizeLeadOutcome({ outcome: "estimate", soldValue: "100" }), /only goes with the result 'Sold'/);
  assert.throws(() => normalizeLeadOutcome({ outcome: "sold", soldAt: "2026-02-30" }), /real calendar dates/);
  assert.throws(() => normalizeLeadOutcome({ outcome: "sold", soldAt: "12/14/2026" }), /2026-12-14/);
  assert.throws(() => normalizeLeadOutcome({ outcome: "sold", estimateAt: "2026-12-15", soldAt: "2026-12-14" }), /before the estimate/);
  assert.throws(() => normalizeLeadOutcome({ outcome: "sold", soldAt: "2026-12-14", soldValue: "abc" }), /number of dollars/);
});

test("times are written in Seattle time and never before the lead", () => {
  assert.equal(toSeattleTime("2026-12-14T03:16:19.337Z"), "2026-12-13 19:16:19");
  assert.equal(toSeattleTime("2026-07-01T19:00:00Z"), "2026-07-01 12:00:00");
  // Lead arrived 19:16 on 13.12 Seattle time; an estimate the same day goes an hour later.
  assert.equal(conversionTime("2026-12-13", "2026-12-14T03:16:19Z"), "2026-12-13 20:16:19");
  // A later day uses noon.
  assert.equal(conversionTime("2026-12-14", "2026-12-14T03:16:19Z"), "2026-12-14 12:00:00");
  // Lead in the morning, estimate that day: noon is already after the lead.
  assert.equal(conversionTime("2026-12-15", "2026-12-15T17:00:00Z"), "2026-12-15 12:00:00");
});

test("Google Ads rows: click IDs only, estimate plus sale for a sold lead, nothing without a click ID", () => {
  const leads = [
    { id: 47, created_at: "2026-12-14T03:16:19Z", gclid: "CjwKgclid47", gbraid: "", outcome: "sold", outcome_estimate_at: null, outcome_sold_at: "2026-12-14", outcome_sold_value: 2500, name: "Private Name", phone: "+12530000000" },
    { id: 44, created_at: "2026-12-10T04:22:20Z", gclid: "", gbraid: "0AAAAbraid44", outcome: "lost", outcome_estimate_at: "2026-12-11", outcome_sold_at: null, outcome_sold_value: null },
    { id: 48, created_at: "2026-12-15T06:12:45Z", gclid: "", gbraid: "", outcome: "sold", outcome_sold_at: "2026-12-16", outcome_sold_value: 900 },
    { id: 30, created_at: "2026-09-01T23:03:00Z", gclid: "CjwKold", outcome: "estimate", outcome_estimate_at: "2026-09-02" },
    { id: 31, created_at: "2026-12-01T10:00:00Z", gclid: "CjwKnone", outcome: "", outcome_estimate_at: "2026-12-02" }
  ];

  const rows = buildGoogleAdsConversionRows(leads, { now });
  assert.deepEqual(rows, [
    { leadId: 47, gclid: "CjwKgclid47", gbraid: "", name: GOOGLE_ADS_CONVERSION_NAMES.estimate, time: "2026-12-14 12:00:00", value: "", currency: "" },
    { leadId: 47, gclid: "CjwKgclid47", gbraid: "", name: GOOGLE_ADS_CONVERSION_NAMES.sale, time: "2026-12-14 12:00:00", value: "2500.00", currency: "USD" },
    { leadId: 44, gclid: "", gbraid: "0AAAAbraid44", name: GOOGLE_ADS_CONVERSION_NAMES.estimate, time: "2026-12-11 12:00:00", value: "", currency: "" }
  ]);

  const csv = buildGoogleAdsConversionCsv(rows);
  assert.equal(
    csv,
    [
      "Parameters:TimeZone=America/Los_Angeles",
      "Google Click ID,GBRAID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency",
      "CjwKgclid47,,Offline - Estimate sent,2026-12-14 12:00:00,,",
      "CjwKgclid47,,Offline - Sale,2026-12-14 12:00:00,2500.00,USD",
      ",0AAAAbraid44,Offline - Estimate sent,2026-12-11 12:00:00,,",
      ""
    ].join("\n")
  );
  assert.doesNotMatch(csv, /Private Name|\+1253/);
});

test("a sale without an amount is still sent, without a value", () => {
  const rows = buildGoogleAdsConversionRows(
    [{ id: 1, created_at: "2026-12-14T03:16:19Z", gclid: "abc", outcome: "sold", outcome_sold_at: "2026-12-14" }],
    { now }
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1].value, "");
  assert.equal(rows[1].currency, "");
});

test("worker and admin page are wired to the results endpoints", async () => {
  const [worker, admin, html, migration] = await Promise.all([
    readFile(new URL("../worker.js", import.meta.url), "utf8"),
    readFile(new URL("../admin.js", import.meta.url), "utf8"),
    readFile(new URL("../admin.html", import.meta.url), "utf8"),
    readFile(new URL("../migrations/0007_lead_outcomes.sql", import.meta.url), "utf8")
  ]);
  assert.match(worker, /url\.pathname === "\/api\/admin\/leads\/outcome"/);
  assert.match(worker, /url\.pathname === "\/api\/admin\/google-ads-conversions\.csv"/);
  assert.match(worker, /handleAdminGoogleAdsConversions[\s\S]*isAuthorizedAdmin/);
  assert.match(admin, /\/api\/admin\/leads\/outcome/);
  assert.match(admin, /\/api\/admin\/google-ads-conversions\.csv/);
  assert.match(html, /data-outcome-editor/);
  assert.match(html, /data-google-ads-file/);
  for (const column of ["outcome", "outcome_estimate_at", "outcome_sold_at", "outcome_sold_value", "outcome_updated_at"]) {
    assert.match(migration, new RegExp(`ADD COLUMN ${column} `));
  }
});
