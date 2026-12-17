-- Additive only: what happened to a lead after it arrived.
-- outcome: '' | estimate | sold | lost. Dates are days in Seattle time (YYYY-MM-DD).
-- Used for the Google Ads offline conversion file (click IDs only, no contact data).

ALTER TABLE leads ADD COLUMN outcome TEXT;
ALTER TABLE leads ADD COLUMN outcome_estimate_at TEXT;
ALTER TABLE leads ADD COLUMN outcome_sold_at TEXT;
ALTER TABLE leads ADD COLUMN outcome_sold_value REAL;
ALTER TABLE leads ADD COLUMN outcome_updated_at TEXT;
