-- Approximate visitor location (Cloudflare IP lookup) for leads and call clicks.
ALTER TABLE leads ADD COLUMN geo_city TEXT;
ALTER TABLE leads ADD COLUMN geo_region TEXT;
ALTER TABLE leads ADD COLUMN geo_postal TEXT;
ALTER TABLE call_clicks ADD COLUMN geo_city TEXT;
ALTER TABLE call_clicks ADD COLUMN geo_region TEXT;
ALTER TABLE call_clicks ADD COLUMN geo_postal TEXT;
