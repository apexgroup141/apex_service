-- Additive only. The Telegram message of a request (so the Apex app can update its buttons), and a small
-- on/off state for the buttons. No secrets here: the bot token stays a Wrangler secret.
ALTER TABLE leads ADD COLUMN tg_message_id INTEGER;

CREATE TABLE IF NOT EXISTS telegram_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);
