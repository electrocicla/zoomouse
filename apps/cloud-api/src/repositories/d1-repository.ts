import {
  isDevicePlatform,
  isDeviceRole,
  isEntitlementProvider,
  isEntitlementWanActive,
  isPlanTier,
  isSubscriptionState,
  isWanSessionState,
  type DevicePlatform,
  type DeviceRecord,
  type DeviceRole,
  type EntitlementProvider,
  type EntitlementSnapshot,
  type PlanTier,
  type SubscriptionState,
  type UserProfile,
  type WanSessionRecord,
  type WanSessionState
} from "@zoomouse/wan-protocol";

export const DEVICE_ONLINE_WINDOW_MS = 120_000;

export interface StoredUser extends UserProfile {
  readonly passwordHash: string;
  readonly passwordSalt: string;
  readonly oidcIssuer: string | null;
  readonly oidcSub: string | null;
  readonly deletedAtMs: number | null;
}

export interface StoredAuthSession {
  readonly id: string;
  readonly userId: string;
  readonly refreshTokenHash: string;
  readonly expiresAtMs: number;
  readonly revokedAtMs: number | null;
  readonly createdAtMs: number;
}

export interface StoredPairingCode {
  readonly code: string;
  readonly accountId: string;
  readonly hostDeviceId: string;
  readonly expiresAtMs: number;
  readonly consumedAtMs: number | null;
  readonly createdAtMs: number;
}

export interface UpsertEntitlementInput {
  readonly accountId: string;
  readonly plan: PlanTier;
  readonly state: SubscriptionState;
  readonly provider: EntitlementProvider;
  readonly externalSubscriptionId: string | null;
  readonly verifiedAtMs: number;
  readonly expiresAtMs: number;
  readonly updatedAtMs: number;
}

export interface StoredPlayPurchase {
  readonly purchaseTokenHash: string;
  readonly accountId: string;
  readonly packageName: string;
  readonly productId: string;
  readonly basePlanId: string | null;
  readonly linkedPurchaseTokenHash: string | null;
  readonly subscriptionState: string;
  readonly acknowledged: boolean;
  readonly expiryTimeMs: number;
  readonly latestOrderId: string | null;
  readonly obfuscatedAccountId: string | null;
  readonly updatedAtMs: number;
}

export interface StoredPlayRtdnEvent {
  readonly eventId: string;
  readonly messageId: string;
  readonly notificationType: number;
  readonly purchaseTokenHash: string | null;
  readonly receivedAtMs: number;
  readonly processedAtMs: number | null;
  readonly status: string;
}

export interface CloudRepository {
  createUser(user: StoredUser): Promise<void>;
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(userId: string): Promise<StoredUser | null>;
  softDeleteUser(userId: string, deletedAtMs: number): Promise<void>;

  createAuthSession(session: StoredAuthSession): Promise<void>;
  findAuthSessionByRefreshHash(refreshTokenHash: string): Promise<StoredAuthSession | null>;
  revokeAuthSession(sessionId: string, revokedAtMs: number): Promise<void>;
  revokeAllUserAuthSessions(userId: string, revokedAtMs: number): Promise<void>;

  getEntitlement(accountId: string, nowMs: number): Promise<EntitlementSnapshot | null>;
  upsertEntitlement(input: UpsertEntitlementInput, nowMs: number): Promise<EntitlementSnapshot>;

  createDevice(device: {
    readonly id: string;
    readonly accountId: string;
    readonly name: string;
    readonly role: DeviceRole;
    readonly platform: DevicePlatform;
    readonly publicKeyFingerprint: string;
    readonly lastSeenAtMs: number;
    readonly createdAtMs: number;
  }): Promise<void>;
  listDevicesByAccount(accountId: string, nowMs: number): Promise<readonly DeviceRecord[]>;
  findDeviceById(deviceId: string, nowMs: number): Promise<DeviceRecord | null>;
  touchDevice(deviceId: string, lastSeenAtMs: number): Promise<void>;
  revokeDevice(deviceId: string, accountId: string, revokedAtMs: number): Promise<boolean>;
  revokeAllAccountDevices(accountId: string, revokedAtMs: number): Promise<void>;

  createPairingCode(record: StoredPairingCode): Promise<void>;
  findPairingCode(code: string): Promise<StoredPairingCode | null>;
  consumePairingCode(code: string, consumedAtMs: number): Promise<boolean>;

  createWanSession(session: WanSessionRecord): Promise<void>;
  listWanSessionsByAccount(accountId: string): Promise<readonly WanSessionRecord[]>;
  findWanSessionById(sessionId: string): Promise<WanSessionRecord | null>;
  closeWanSession(sessionId: string, accountId: string, state: WanSessionState, closedAtMs: number): Promise<boolean>;
  revokeActiveWanSessionsForDevice(deviceId: string, closedAtMs: number): Promise<readonly string[]>;
  revokeAllAccountWanSessions(accountId: string, closedAtMs: number): Promise<readonly string[]>;

  findPlayPurchaseByTokenHash(purchaseTokenHash: string): Promise<StoredPlayPurchase | null>;
  upsertPlayPurchase(purchase: StoredPlayPurchase): Promise<void>;
  markPlayPurchaseAcknowledged(purchaseTokenHash: string, updatedAtMs: number): Promise<void>;

  findPlayRtdnEventByMessageId(messageId: string): Promise<StoredPlayRtdnEvent | null>;
  insertPlayRtdnEvent(event: StoredPlayRtdnEvent): Promise<boolean>;
  updatePlayRtdnEventStatus(messageId: string, status: string, processedAtMs: number): Promise<void>;
}

function asString(row: Readonly<Record<string, unknown>>, key: string): string {
  const value = row[key];
  if (typeof value !== "string") {
    throw new Error(`Invalid D1 column "${key}": expected string`);
  }
  return value;
}

function asNullableString(row: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error(`Invalid D1 column "${key}": expected string or null`);
  }
  return value;
}

function asNumber(row: Readonly<Record<string, unknown>>, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid D1 column "${key}": expected number`);
  }
  return value;
}

function asNullableNumber(row: Readonly<Record<string, unknown>>, key: string): number | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid D1 column "${key}": expected number or null`);
  }
  return value;
}

function mapUserRow(row: Readonly<Record<string, unknown>>): StoredUser {
  return {
    id: asString(row, "id"),
    email: asString(row, "email"),
    displayName: asString(row, "display_name"),
    passwordHash: asString(row, "password_hash"),
    passwordSalt: asString(row, "password_salt"),
    oidcIssuer: asNullableString(row, "oidc_issuer"),
    oidcSub: asNullableString(row, "oidc_sub"),
    createdAtMs: asNumber(row, "created_at_ms"),
    deletedAtMs: asNullableNumber(row, "deleted_at_ms")
  };
}

function mapAuthSessionRow(row: Readonly<Record<string, unknown>>): StoredAuthSession {
  return {
    id: asString(row, "id"),
    userId: asString(row, "user_id"),
    refreshTokenHash: asString(row, "refresh_token_hash"),
    expiresAtMs: asNumber(row, "expires_at_ms"),
    revokedAtMs: asNullableNumber(row, "revoked_at_ms"),
    createdAtMs: asNumber(row, "created_at_ms")
  };
}

function mapEntitlementRow(row: Readonly<Record<string, unknown>>, nowMs: number): EntitlementSnapshot {
  const planRaw = asString(row, "plan");
  const stateRaw = asString(row, "state");
  const providerRaw = asString(row, "provider");
  if (!isPlanTier(planRaw) || !isSubscriptionState(stateRaw) || !isEntitlementProvider(providerRaw)) {
    throw new Error("Invalid entitlement enum values in D1");
  }
  const base: EntitlementSnapshot = {
    accountId: asString(row, "account_id"),
    plan: planRaw,
    state: stateRaw,
    provider: providerRaw,
    verifiedAtMs: asNumber(row, "verified_at_ms"),
    expiresAtMs: asNumber(row, "expires_at_ms"),
    wanEnabled: false
  };
  return {
    ...base,
    wanEnabled: isEntitlementWanActive(base, nowMs)
  };
}

function mapDeviceRow(row: Readonly<Record<string, unknown>>, nowMs: number): DeviceRecord {
  const roleRaw = asString(row, "role");
  const platformRaw = asString(row, "platform");
  if (!isDeviceRole(roleRaw) || !isDevicePlatform(platformRaw)) {
    throw new Error("Invalid device enum values in D1");
  }
  const lastSeenAtMs = asNumber(row, "last_seen_at_ms");
  const revokedAtMs = asNullableNumber(row, "revoked_at_ms");
  return {
    id: asString(row, "id"),
    accountId: asString(row, "account_id"),
    name: asString(row, "name"),
    role: roleRaw,
    platform: platformRaw,
    publicKeyFingerprint: asString(row, "public_key_fingerprint"),
    online: revokedAtMs === null && nowMs - lastSeenAtMs <= DEVICE_ONLINE_WINDOW_MS,
    lastSeenAtMs,
    createdAtMs: asNumber(row, "created_at_ms"),
    revokedAtMs
  };
}

function mapPairingCodeRow(row: Readonly<Record<string, unknown>>): StoredPairingCode {
  return {
    code: asString(row, "code"),
    accountId: asString(row, "account_id"),
    hostDeviceId: asString(row, "host_device_id"),
    expiresAtMs: asNumber(row, "expires_at_ms"),
    consumedAtMs: asNullableNumber(row, "consumed_at_ms"),
    createdAtMs: asNumber(row, "created_at_ms")
  };
}

function mapWanSessionRow(row: Readonly<Record<string, unknown>>): WanSessionRecord {
  const stateRaw = asString(row, "state");
  if (!isWanSessionState(stateRaw)) {
    throw new Error("Invalid wan_session state in D1");
  }
  return {
    sessionId: asString(row, "session_id"),
    accountId: asString(row, "account_id"),
    hostDeviceId: asString(row, "host_device_id"),
    controllerDeviceId: asString(row, "controller_device_id"),
    transportBindingId: asString(row, "transport_binding_id"),
    state: stateRaw,
    createdAtMs: asNumber(row, "created_at_ms"),
    expiresAtMs: asNumber(row, "expires_at_ms")
  };
}

function mapPlayPurchaseRow(row: Readonly<Record<string, unknown>>): StoredPlayPurchase {
  return {
    purchaseTokenHash: asString(row, "purchase_token_hash"),
    accountId: asString(row, "account_id"),
    packageName: asString(row, "package_name"),
    productId: asString(row, "product_id"),
    basePlanId: asNullableString(row, "base_plan_id"),
    linkedPurchaseTokenHash: asNullableString(row, "linked_purchase_token_hash"),
    subscriptionState: asString(row, "subscription_state"),
    acknowledged: asNumber(row, "acknowledged") === 1,
    expiryTimeMs: asNumber(row, "expiry_time_ms"),
    latestOrderId: asNullableString(row, "latest_order_id"),
    obfuscatedAccountId: asNullableString(row, "obfuscated_account_id"),
    updatedAtMs: asNumber(row, "updated_at_ms")
  };
}

function mapPlayRtdnEventRow(row: Readonly<Record<string, unknown>>): StoredPlayRtdnEvent {
  return {
    eventId: asString(row, "event_id"),
    messageId: asString(row, "message_id"),
    notificationType: asNumber(row, "notification_type"),
    purchaseTokenHash: asNullableString(row, "purchase_token_hash"),
    receivedAtMs: asNumber(row, "received_at_ms"),
    processedAtMs: asNullableNumber(row, "processed_at_ms"),
    status: asString(row, "status")
  };
}

export class D1CloudRepository implements CloudRepository {
  private readonly db: D1Database;

  public constructor(db: D1Database) {
    this.db = db;
  }

  public async createUser(user: StoredUser): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO users (id, email, display_name, password_hash, password_salt, oidc_issuer, oidc_sub, created_at_ms, deleted_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
      )
      .bind(
        user.id,
        user.email,
        user.displayName,
        user.passwordHash,
        user.passwordSalt,
        user.oidcIssuer,
        user.oidcSub,
        user.createdAtMs,
        user.deletedAtMs
      )
      .run();
  }

  public async findUserByEmail(email: string): Promise<StoredUser | null> {
    const row = await this.db
      .prepare(`SELECT * FROM users WHERE email = ?1 AND deleted_at_ms IS NULL LIMIT 1`)
      .bind(email)
      .first<Record<string, unknown>>();
    return row === null ? null : mapUserRow(row);
  }

  public async findUserById(userId: string): Promise<StoredUser | null> {
    const row = await this.db
      .prepare(`SELECT * FROM users WHERE id = ?1 AND deleted_at_ms IS NULL LIMIT 1`)
      .bind(userId)
      .first<Record<string, unknown>>();
    return row === null ? null : mapUserRow(row);
  }

  public async softDeleteUser(userId: string, deletedAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE users SET deleted_at_ms = ?1 WHERE id = ?2 AND deleted_at_ms IS NULL`)
      .bind(deletedAtMs, userId)
      .run();
  }

  public async createAuthSession(session: StoredAuthSession): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at_ms, revoked_at_ms, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
      )
      .bind(
        session.id,
        session.userId,
        session.refreshTokenHash,
        session.expiresAtMs,
        session.revokedAtMs,
        session.createdAtMs
      )
      .run();
  }

  public async findAuthSessionByRefreshHash(refreshTokenHash: string): Promise<StoredAuthSession | null> {
    const row = await this.db
      .prepare(`SELECT * FROM auth_sessions WHERE refresh_token_hash = ?1 LIMIT 1`)
      .bind(refreshTokenHash)
      .first<Record<string, unknown>>();
    return row === null ? null : mapAuthSessionRow(row);
  }

  public async revokeAuthSession(sessionId: string, revokedAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE auth_sessions SET revoked_at_ms = ?1 WHERE id = ?2 AND revoked_at_ms IS NULL`)
      .bind(revokedAtMs, sessionId)
      .run();
  }

  public async revokeAllUserAuthSessions(userId: string, revokedAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE auth_sessions SET revoked_at_ms = ?1 WHERE user_id = ?2 AND revoked_at_ms IS NULL`)
      .bind(revokedAtMs, userId)
      .run();
  }

  public async getEntitlement(accountId: string, nowMs: number): Promise<EntitlementSnapshot | null> {
    const row = await this.db
      .prepare(`SELECT * FROM entitlements WHERE account_id = ?1 LIMIT 1`)
      .bind(accountId)
      .first<Record<string, unknown>>();
    return row === null ? null : mapEntitlementRow(row, nowMs);
  }

  public async upsertEntitlement(input: UpsertEntitlementInput, nowMs: number): Promise<EntitlementSnapshot> {
    await this.db
      .prepare(
        `INSERT INTO entitlements (account_id, plan, state, provider, external_subscription_id, verified_at_ms, expires_at_ms, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(account_id) DO UPDATE SET
           plan = excluded.plan,
           state = excluded.state,
           provider = excluded.provider,
           external_subscription_id = excluded.external_subscription_id,
           verified_at_ms = excluded.verified_at_ms,
           expires_at_ms = excluded.expires_at_ms,
           updated_at_ms = excluded.updated_at_ms`
      )
      .bind(
        input.accountId,
        input.plan,
        input.state,
        input.provider,
        input.externalSubscriptionId,
        input.verifiedAtMs,
        input.expiresAtMs,
        input.updatedAtMs
      )
      .run();

    const base: EntitlementSnapshot = {
      accountId: input.accountId,
      plan: input.plan,
      state: input.state,
      provider: input.provider,
      verifiedAtMs: input.verifiedAtMs,
      expiresAtMs: input.expiresAtMs,
      wanEnabled: false
    };
    return {
      ...base,
      wanEnabled: isEntitlementWanActive(base, nowMs)
    };
  }

  public async createDevice(device: {
    readonly id: string;
    readonly accountId: string;
    readonly name: string;
    readonly role: DeviceRole;
    readonly platform: DevicePlatform;
    readonly publicKeyFingerprint: string;
    readonly lastSeenAtMs: number;
    readonly createdAtMs: number;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO devices (id, account_id, name, role, platform, public_key_fingerprint, last_seen_at_ms, created_at_ms, revoked_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL)`
      )
      .bind(
        device.id,
        device.accountId,
        device.name,
        device.role,
        device.platform,
        device.publicKeyFingerprint,
        device.lastSeenAtMs,
        device.createdAtMs
      )
      .run();
  }

  public async listDevicesByAccount(accountId: string, nowMs: number): Promise<readonly DeviceRecord[]> {
    const result = await this.db
      .prepare(`SELECT * FROM devices WHERE account_id = ?1 ORDER BY created_at_ms DESC`)
      .bind(accountId)
      .all<Record<string, unknown>>();
    return result.results.map(row => mapDeviceRow(row, nowMs));
  }

  public async findDeviceById(deviceId: string, nowMs: number): Promise<DeviceRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM devices WHERE id = ?1 LIMIT 1`)
      .bind(deviceId)
      .first<Record<string, unknown>>();
    return row === null ? null : mapDeviceRow(row, nowMs);
  }

  public async touchDevice(deviceId: string, lastSeenAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE devices SET last_seen_at_ms = ?1 WHERE id = ?2 AND revoked_at_ms IS NULL`)
      .bind(lastSeenAtMs, deviceId)
      .run();
  }

  public async revokeDevice(deviceId: string, accountId: string, revokedAtMs: number): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE devices SET revoked_at_ms = ?1 WHERE id = ?2 AND account_id = ?3 AND revoked_at_ms IS NULL`)
      .bind(revokedAtMs, deviceId, accountId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  public async revokeAllAccountDevices(accountId: string, revokedAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE devices SET revoked_at_ms = ?1 WHERE account_id = ?2 AND revoked_at_ms IS NULL`)
      .bind(revokedAtMs, accountId)
      .run();
  }

  public async createPairingCode(record: StoredPairingCode): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO pairing_codes (code, account_id, host_device_id, expires_at_ms, consumed_at_ms, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
      )
      .bind(
        record.code,
        record.accountId,
        record.hostDeviceId,
        record.expiresAtMs,
        record.consumedAtMs,
        record.createdAtMs
      )
      .run();
  }

  public async findPairingCode(code: string): Promise<StoredPairingCode | null> {
    const row = await this.db
      .prepare(`SELECT * FROM pairing_codes WHERE code = ?1 LIMIT 1`)
      .bind(code)
      .first<Record<string, unknown>>();
    return row === null ? null : mapPairingCodeRow(row);
  }

  public async consumePairingCode(code: string, consumedAtMs: number): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE pairing_codes SET consumed_at_ms = ?1 WHERE code = ?2 AND consumed_at_ms IS NULL AND expires_at_ms > ?1`)
      .bind(consumedAtMs, code)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  public async createWanSession(session: WanSessionRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO wan_sessions (session_id, account_id, host_device_id, controller_device_id, transport_binding_id, state, created_at_ms, expires_at_ms, closed_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL)`
      )
      .bind(
        session.sessionId,
        session.accountId,
        session.hostDeviceId,
        session.controllerDeviceId,
        session.transportBindingId,
        session.state,
        session.createdAtMs,
        session.expiresAtMs
      )
      .run();
  }

  public async listWanSessionsByAccount(accountId: string): Promise<readonly WanSessionRecord[]> {
    const result = await this.db
      .prepare(`SELECT * FROM wan_sessions WHERE account_id = ?1 ORDER BY created_at_ms DESC`)
      .bind(accountId)
      .all<Record<string, unknown>>();
    return result.results.map(row => mapWanSessionRow(row));
  }

  public async findWanSessionById(sessionId: string): Promise<WanSessionRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM wan_sessions WHERE session_id = ?1 LIMIT 1`)
      .bind(sessionId)
      .first<Record<string, unknown>>();
    return row === null ? null : mapWanSessionRow(row);
  }

  public async closeWanSession(
    sessionId: string,
    accountId: string,
    state: WanSessionState,
    closedAtMs: number
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE wan_sessions SET state = ?1, closed_at_ms = ?2 WHERE session_id = ?3 AND account_id = ?4 AND state = 'active'`
      )
      .bind(state, closedAtMs, sessionId, accountId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  public async revokeActiveWanSessionsForDevice(deviceId: string, closedAtMs: number): Promise<readonly string[]> {
    const existing = await this.db
      .prepare(
        `SELECT session_id FROM wan_sessions WHERE state = 'active' AND (host_device_id = ?1 OR controller_device_id = ?1)`
      )
      .bind(deviceId)
      .all<Record<string, unknown>>();
    const ids = existing.results.map(row => asString(row, "session_id"));
    if (ids.length > 0) {
      await this.db
        .prepare(
          `UPDATE wan_sessions SET state = 'revoked', closed_at_ms = ?1 WHERE state = 'active' AND (host_device_id = ?2 OR controller_device_id = ?2)`
        )
        .bind(closedAtMs, deviceId)
        .run();
    }
    return ids;
  }

  public async revokeAllAccountWanSessions(accountId: string, closedAtMs: number): Promise<readonly string[]> {
    const existing = await this.db
      .prepare(`SELECT session_id FROM wan_sessions WHERE account_id = ?1 AND state = 'active'`)
      .bind(accountId)
      .all<Record<string, unknown>>();
    const ids = existing.results.map(row => asString(row, "session_id"));
    if (ids.length > 0) {
      await this.db
        .prepare(`UPDATE wan_sessions SET state = 'revoked', closed_at_ms = ?1 WHERE account_id = ?2 AND state = 'active'`)
        .bind(closedAtMs, accountId)
        .run();
    }
    return ids;
  }

  public async findPlayPurchaseByTokenHash(purchaseTokenHash: string): Promise<StoredPlayPurchase | null> {
    const row = await this.db
      .prepare(`SELECT * FROM play_purchases WHERE purchase_token_hash = ?1 LIMIT 1`)
      .bind(purchaseTokenHash)
      .first<Record<string, unknown>>();
    return row === null ? null : mapPlayPurchaseRow(row);
  }

  public async upsertPlayPurchase(purchase: StoredPlayPurchase): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO play_purchases (
           purchase_token_hash, account_id, package_name, product_id, base_plan_id,
           linked_purchase_token_hash, subscription_state, acknowledged, expiry_time_ms,
           latest_order_id, obfuscated_account_id, updated_at_ms
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(purchase_token_hash) DO UPDATE SET
           package_name = excluded.package_name,
           product_id = excluded.product_id,
           base_plan_id = excluded.base_plan_id,
           linked_purchase_token_hash = excluded.linked_purchase_token_hash,
           subscription_state = excluded.subscription_state,
           acknowledged = CASE WHEN play_purchases.acknowledged = 1 THEN 1 ELSE excluded.acknowledged END,
           expiry_time_ms = excluded.expiry_time_ms,
           latest_order_id = excluded.latest_order_id,
           obfuscated_account_id = excluded.obfuscated_account_id,
           updated_at_ms = excluded.updated_at_ms`
      )
      .bind(
        purchase.purchaseTokenHash,
        purchase.accountId,
        purchase.packageName,
        purchase.productId,
        purchase.basePlanId,
        purchase.linkedPurchaseTokenHash,
        purchase.subscriptionState,
        purchase.acknowledged ? 1 : 0,
        purchase.expiryTimeMs,
        purchase.latestOrderId,
        purchase.obfuscatedAccountId,
        purchase.updatedAtMs
      )
      .run();
  }

  public async markPlayPurchaseAcknowledged(purchaseTokenHash: string, updatedAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE play_purchases SET acknowledged = 1, updated_at_ms = ?1 WHERE purchase_token_hash = ?2`)
      .bind(updatedAtMs, purchaseTokenHash)
      .run();
  }

  public async findPlayRtdnEventByMessageId(messageId: string): Promise<StoredPlayRtdnEvent | null> {
    const row = await this.db
      .prepare(`SELECT * FROM play_rtdn_events WHERE message_id = ?1 LIMIT 1`)
      .bind(messageId)
      .first<Record<string, unknown>>();
    return row === null ? null : mapPlayRtdnEventRow(row);
  }

  public async insertPlayRtdnEvent(event: StoredPlayRtdnEvent): Promise<boolean> {
    const res = await this.db
      .prepare(
        `INSERT OR IGNORE INTO play_rtdn_events (
           event_id, message_id, notification_type, purchase_token_hash,
           received_at_ms, processed_at_ms, status
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
      )
      .bind(
        event.eventId,
        event.messageId,
        event.notificationType,
        event.purchaseTokenHash,
        event.receivedAtMs,
        event.processedAtMs,
        event.status
      )
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  public async updatePlayRtdnEventStatus(messageId: string, status: string, processedAtMs: number): Promise<void> {
    await this.db
      .prepare(`UPDATE play_rtdn_events SET status = ?1, processed_at_ms = ?2 WHERE message_id = ?3`)
      .bind(status, processedAtMs, messageId)
      .run();
  }
}
