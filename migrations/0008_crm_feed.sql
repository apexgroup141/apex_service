-- Additive only. Ad labels that were parsed from the form but not kept in their own columns,
-- and who set a lead's result (NULL = the admin page, 'crm' = the Apex Estimates app).
ALTER TABLE leads ADD COLUMN utm_content TEXT;
ALTER TABLE leads ADD COLUMN utm_term TEXT;
ALTER TABLE leads ADD COLUMN apex_offer TEXT;
ALTER TABLE leads ADD COLUMN outcome_source TEXT;

CREATE INDEX IF NOT EXISTS leads_outcome_updated_idx ON leads (outcome_updated_at);
