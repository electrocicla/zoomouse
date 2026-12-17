import {
  isEntitlementWanActive,
  type EntitlementProvider,
  type EntitlementSnapshot
} from "@zoomouse/wan-protocol";
import type { CloudRepository } from "../repositories/d1-repository.ts";
import type { ClockFn } from "../types/env.ts";
import { ProSubscriptionRequiredError } from "../types/errors.ts";

const DEFAULT_PRO_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export interface ActivateProInput {
  readonly accountId: string;
  readonly provider?: Exclude<EntitlementProvider, "none">;
  readonly externalSubscriptionId?: string | null;
  readonly durationMs?: number;
}

export interface CancelProInput {
  readonly accountId: string;
  readonly immediate?: boolean;
}

export class EntitlementService {
  private readonly repo: CloudRepository;
  private readonly now: ClockFn;

  public constructor(repo: CloudRepository, now: ClockFn = () => Date.now()) {
    this.repo = repo;
    this.now = now;
  }

  public async getEntitlement(accountId: string): Promise<EntitlementSnapshot> {
    const nowMs = this.now();
    const existing = await this.repo.getEntitlement(accountId, nowMs);
    if (existing !== null) {
      return existing;
    }
    return this.repo.upsertEntitlement(
      {
        accountId,
        plan: "free",
        state: "expired",
        provider: "none",
        externalSubscriptionId: null,
        verifiedAtMs: nowMs,
        expiresAtMs: 0,
        updatedAtMs: nowMs
      },
      nowMs
    );
  }

  public async activatePro(input: ActivateProInput): Promise<EntitlementSnapshot> {
    const nowMs = this.now();
    const durationMs = input.durationMs !== undefined && input.durationMs > 0
      ? input.durationMs
      : DEFAULT_PRO_DURATION_MS;
    const provider = input.provider ?? "web";
    return this.repo.upsertEntitlement(
      {
        accountId: input.accountId,
        plan: "pro",
        state: "active",
        provider,
        externalSubscriptionId: input.externalSubscriptionId ?? null,
        verifiedAtMs: nowMs,
        expiresAtMs: nowMs + durationMs,
        updatedAtMs: nowMs
      },
      nowMs
    );
  }

  public async cancelPro(input: CancelProInput): Promise<EntitlementSnapshot> {
    const nowMs = this.now();
    const current = await this.getEntitlement(input.accountId);
    if (current.plan !== "pro") {
      return current;
    }
    const immediate = input.immediate === true;
    const stillUnexpired = !immediate && current.expiresAtMs > nowMs;
    return this.repo.upsertEntitlement(
      {
        accountId: input.accountId,
        plan: stillUnexpired ? "pro" : "free",
        state: stillUnexpired ? "canceled-unexpired" : "revoked",
        provider: current.provider,
        externalSubscriptionId: null,
        verifiedAtMs: nowMs,
        expiresAtMs: stillUnexpired ? current.expiresAtMs : nowMs,
        updatedAtMs: nowMs
      },
      nowMs
    );
  }

  public async assertProWanEntitlement(accountId: string): Promise<EntitlementSnapshot> {
    const nowMs = this.now();
    const entitlement = await this.getEntitlement(accountId);
    if (!isEntitlementWanActive(entitlement, nowMs)) {
      throw new ProSubscriptionRequiredError();
    }
    return entitlement;
  }
}
