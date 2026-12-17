-- Zoomouse Cloud API initial D1 SQLite schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  oidc_issuer TEXT,
  oidc_sub TEXT,
  created_at_ms INTEGER NOT NULL,
  deleted_at_ms INTEGER
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  refresh_token_hash TEXT UNIQUE NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at_ms ON auth_sessions(expires_at_ms);

CREATE TABLE IF NOT EXISTS entitlements (
  account_id TEXT PRIMARY KEY NOT NULL,
  plan TEXT NOT NULL,
  state TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_subscription_id TEXT,
  verified_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_entitlements_expires_at_ms ON entitlements(expires_at_ms);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  platform TEXT NOT NULL,
  public_key_fingerprint TEXT NOT NULL,
  last_seen_at_ms INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER,
  FOREIGN KEY (account_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_devices_account_id ON devices(account_id);

CREATE TABLE IF NOT EXISTS pairing_codes (
  code TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  host_device_id TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES users(id),
  FOREIGN KEY (host_device_id) REFERENCES devices(id)
);

CREATE INDEX IF NOT EXISTS idx_pairing_codes_account_id ON pairing_codes(account_id);
CREATE INDEX IF NOT EXISTS idx_pairing_codes_expires_at_ms ON pairing_codes(expires_at_ms);

CREATE TABLE IF NOT EXISTS wan_sessions (
  session_id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  host_device_id TEXT NOT NULL,
  controller_device_id TEXT NOT NULL,
  transport_binding_id TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  closed_at_ms INTEGER,
  FOREIGN KEY (account_id) REFERENCES users(id),
  FOREIGN KEY (host_device_id) REFERENCES devices(id),
  FOREIGN KEY (controller_device_id) REFERENCES devices(id)
);

CREATE INDEX IF NOT EXISTS idx_wan_sessions_account_id ON wan_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_wan_sessions_expires_at_ms ON wan_sessions(expires_at_ms);
