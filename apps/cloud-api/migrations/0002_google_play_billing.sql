-- Zoomouse Google Play Billing schema
-- Stores SHA-256 hashed purchase tokens (never raw purchase tokens) and RTDN deduplication ledger.

CREATE TABLE IF NOT EXISTS play_purchases (
  purchase_token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  package_name TEXT NOT NULL,
  product_id TEXT NOT NULL,
  base_plan_id TEXT,
  linked_purchase_token_hash TEXT,
  subscription_state TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  expiry_time_ms INTEGER NOT NULL,
  latest_order_id TEXT,
  obfuscated_account_id TEXT,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_play_purchases_account_id
  ON play_purchases(account_id);

CREATE INDEX IF NOT EXISTS idx_play_purchases_obfuscated_account_id
  ON play_purchases(obfuscated_account_id);

CREATE TABLE IF NOT EXISTS play_rtdn_events (
  event_id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL UNIQUE,
  notification_type INTEGER NOT NULL,
  purchase_token_hash TEXT,
  received_at_ms INTEGER NOT NULL,
  processed_at_ms INTEGER,
  status TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_play_rtdn_events_token_hash
  ON play_rtdn_events(purchase_token_hash);
