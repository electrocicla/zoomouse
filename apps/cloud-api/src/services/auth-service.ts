import type { AuthResponse, EntitlementSnapshot, UserProfile } from "@zoomouse/wan-protocol";
import { REFRESH_TOKEN_TTL_MS, signAccessToken } from "../crypto/jwt.ts";
import {
  generatePrefixedId,
  generateSecureToken,
  hashPassword,
  sha256Hex,
  verifyPassword
} from "../crypto/password.ts";
import type { CloudRepository, StoredUser } from "../repositories/d1-repository.ts";
import type { ClockFn } from "../types/env.ts";
import { ConflictError, UnauthorizedError } from "../types/errors.ts";
import type { EntitlementService } from "./entitlement-service.ts";

export interface RegisterInput {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface MeSnapshot {
  readonly user: UserProfile;
  readonly entitlement: EntitlementSnapshot;
}

function toUserProfile(user: StoredUser): UserProfile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAtMs: user.createdAtMs
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class AuthService {
  private readonly repo: CloudRepository;
  private readonly entitlements: EntitlementService;
  private readonly jwtSecret: string;
  private readonly now: ClockFn;

  public constructor(
    repo: CloudRepository,
    entitlements: EntitlementService,
    jwtSecret: string,
    now: ClockFn = () => Date.now()
  ) {
    this.repo = repo;
    this.entitlements = entitlements;
    this.jwtSecret = jwtSecret;
    this.now = now;
  }

  public async register(input: RegisterInput): Promise<AuthResponse> {
    const email = normalizeEmail(input.email);
    const existing = await this.repo.findUserByEmail(email);
    if (existing !== null) {
      throw new ConflictError("email_already_registered", "Ya existe una cuenta registrada con ese correo.");
    }
    const nowMs = this.now();
    const { hash, salt } = await hashPassword(input.password);
    const user: StoredUser = {
      id: generatePrefixedId("usr"),
      email,
      displayName: input.displayName.trim(),
      passwordHash: hash,
      passwordSalt: salt,
      oidcIssuer: null,
      oidcSub: null,
      createdAtMs: nowMs,
      deletedAtMs: null
    };
    await this.repo.createUser(user);
    const entitlement = await this.entitlements.getEntitlement(user.id);
    return this.issueSessionTokens(user, entitlement, nowMs);
  }

  public async login(input: LoginInput): Promise<AuthResponse> {
    const email = normalizeEmail(input.email);
    const user = await this.repo.findUserByEmail(email);
    if (user === null) {
      throw new UnauthorizedError("invalid_credentials", "Correo o contraseña incorrectos.");
    }
    const valid = await verifyPassword(input.password, user.passwordHash, user.passwordSalt);
    if (!valid) {
      throw new UnauthorizedError("invalid_credentials", "Correo o contraseña incorrectos.");
    }
    const nowMs = this.now();
    const entitlement = await this.entitlements.getEntitlement(user.id);
    return this.issueSessionTokens(user, entitlement, nowMs);
  }

  public async refresh(refreshToken: string): Promise<AuthResponse> {
    const nowMs = this.now();
    const tokenHash = await sha256Hex(refreshToken);
    const session = await this.repo.findAuthSessionByRefreshHash(tokenHash);
    if (session === null || session.revokedAtMs !== null || session.expiresAtMs <= nowMs) {
      throw new UnauthorizedError("invalid_refresh_token", "La sesión expiró o fue revocada.");
    }
    const user = await this.repo.findUserById(session.userId);
    if (user === null) {
      await this.repo.revokeAuthSession(session.id, nowMs);
      throw new UnauthorizedError("account_deleted", "La cuenta ya no está disponible.");
    }
    await this.repo.revokeAuthSession(session.id, nowMs);
    const entitlement = await this.entitlements.getEntitlement(user.id);
    return this.issueSessionTokens(user, entitlement, nowMs);
  }

  public async logout(params: { readonly sessionId?: string; readonly refreshToken?: string }): Promise<void> {
    const nowMs = this.now();
    if (params.sessionId !== undefined && params.sessionId.length > 0) {
      await this.repo.revokeAuthSession(params.sessionId, nowMs);
    }
    if (params.refreshToken !== undefined && params.refreshToken.length > 0) {
      const tokenHash = await sha256Hex(params.refreshToken);
      const session = await this.repo.findAuthSessionByRefreshHash(tokenHash);
      if (session !== null) {
        await this.repo.revokeAuthSession(session.id, nowMs);
      }
    }
  }

  public async getMe(userId: string): Promise<MeSnapshot> {
    const user = await this.repo.findUserById(userId);
    if (user === null) {
      throw new UnauthorizedError("account_not_found", "Cuenta no encontrada.");
    }
    const entitlement = await this.entitlements.getEntitlement(user.id);
    return {
      user: toUserProfile(user),
      entitlement
    };
  }

  public async deleteAccount(userId: string): Promise<readonly string[]> {
    const nowMs = this.now();
    await this.repo.softDeleteUser(userId, nowMs);
    await this.repo.revokeAllUserAuthSessions(userId, nowMs);
    await this.repo.revokeAllAccountDevices(userId, nowMs);
    return this.repo.revokeAllAccountWanSessions(userId, nowMs);
  }

  private async issueSessionTokens(
    user: StoredUser,
    entitlement: EntitlementSnapshot,
    nowMs: number
  ): Promise<AuthResponse> {
    const sessionId = generatePrefixedId("aut");
    const refreshToken = generateSecureToken(32);
    const refreshTokenHash = await sha256Hex(refreshToken);

    await this.repo.createAuthSession({
      id: sessionId,
      userId: user.id,
      refreshTokenHash,
      expiresAtMs: nowMs + REFRESH_TOKEN_TTL_MS,
      revokedAtMs: null,
      createdAtMs: nowMs
    });

    const signed = await signAccessToken(
      {
        userId: user.id,
        email: user.email,
        sessionId,
        nowMs
      },
      this.jwtSecret
    );

    return {
      user: toUserProfile(user),
      accessToken: signed.token,
      refreshToken,
      expiresAtMs: signed.expiresAtMs,
      entitlement
    };
  }
}
