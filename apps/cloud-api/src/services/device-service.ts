import type { DevicePlatform, DeviceRecord, DeviceRole } from "@zoomouse/wan-protocol";
import { generatePairingCode, generatePrefixedId } from "../crypto/password.ts";
import type { CloudRepository } from "../repositories/d1-repository.ts";
import type { ClockFn } from "../types/env.ts";
import { BadRequestError, ForbiddenError, NotFoundError } from "../types/errors.ts";

const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;

export interface EnrollDeviceInput {
  readonly accountId: string;
  readonly name: string;
  readonly role: DeviceRole;
  readonly platform: DevicePlatform;
  readonly publicKeyFingerprint: string;
}

export interface PairingCodeSnapshot {
  readonly code: string;
  readonly hostDeviceId: string;
  readonly expiresAtMs: number;
}

export interface PairWithCodeInput {
  readonly accountId: string;
  readonly code: string;
  readonly controllerName: string;
  readonly platform: DevicePlatform;
  readonly publicKeyFingerprint: string;
}

export interface PairWithCodeResult {
  readonly hostDevice: DeviceRecord;
  readonly controllerDevice: DeviceRecord;
}

export class DeviceService {
  private readonly repo: CloudRepository;
  private readonly now: ClockFn;

  public constructor(repo: CloudRepository, now: ClockFn = () => Date.now()) {
    this.repo = repo;
    this.now = now;
  }

  public async listDevices(accountId: string): Promise<readonly DeviceRecord[]> {
    return this.repo.listDevicesByAccount(accountId, this.now());
  }

  public async enrollDevice(input: EnrollDeviceInput): Promise<DeviceRecord> {
    const nowMs = this.now();
    const id = generatePrefixedId("dev");
    await this.repo.createDevice({
      id,
      accountId: input.accountId,
      name: input.name.trim(),
      role: input.role,
      platform: input.platform,
      publicKeyFingerprint: input.publicKeyFingerprint.trim(),
      lastSeenAtMs: nowMs,
      createdAtMs: nowMs
    });
    return {
      id,
      accountId: input.accountId,
      name: input.name.trim(),
      role: input.role,
      platform: input.platform,
      publicKeyFingerprint: input.publicKeyFingerprint.trim(),
      online: true,
      lastSeenAtMs: nowMs,
      createdAtMs: nowMs,
      revokedAtMs: null
    };
  }

  public async createPairingCode(accountId: string, hostDeviceId: string): Promise<PairingCodeSnapshot> {
    const nowMs = this.now();
    const host = await this.repo.findDeviceById(hostDeviceId, nowMs);
    if (host === null || host.accountId !== accountId) {
      throw new NotFoundError("host_device_not_found", "El equipo anfitrión no existe en esta cuenta.");
    }
    if (host.revokedAtMs !== null) {
      throw new ForbiddenError("device_revoked", "El equipo anfitrión fue revocado.");
    }
    if (host.role !== "host") {
      throw new BadRequestError("invalid_device_role", "Solo un dispositivo anfitrión (host) puede generar un código de vinculación.");
    }

    const code = generatePairingCode(6);
    const expiresAtMs = nowMs + PAIRING_CODE_TTL_MS;
    await this.repo.createPairingCode({
      code,
      accountId,
      hostDeviceId,
      expiresAtMs,
      consumedAtMs: null,
      createdAtMs: nowMs
    });
    await this.repo.touchDevice(hostDeviceId, nowMs);
    return {
      code,
      hostDeviceId,
      expiresAtMs
    };
  }

  public async pairWithCode(input: PairWithCodeInput): Promise<PairWithCodeResult> {
    const nowMs = this.now();
    const normalizedCode = input.code.trim().toUpperCase();
    const record = await this.repo.findPairingCode(normalizedCode);
    if (record === null) {
      throw new NotFoundError("pairing_code_not_found", "Código de vinculación no encontrado.");
    }
    if (record.accountId !== input.accountId) {
      throw new ForbiddenError("pairing_code_account_mismatch", "El código pertenece a otra cuenta.");
    }
    if (record.consumedAtMs !== null) {
      throw new BadRequestError("pairing_code_used", "Este código de vinculación ya fue utilizado.");
    }
    if (record.expiresAtMs <= nowMs) {
      throw new BadRequestError("pairing_code_expired", "El código de vinculación expiró.");
    }

    const host = await this.repo.findDeviceById(record.hostDeviceId, nowMs);
    if (host === null || host.revokedAtMs !== null) {
      throw new ForbiddenError("host_device_unavailable", "El equipo anfitrión ya no está disponible.");
    }

    const consumed = await this.repo.consumePairingCode(normalizedCode, nowMs);
    if (!consumed) {
      throw new BadRequestError("pairing_code_used", "Este código de vinculación ya fue utilizado o expiró.");
    }

    const controllerDevice = await this.enrollDevice({
      accountId: input.accountId,
      name: input.controllerName,
      role: "controller",
      platform: input.platform,
      publicKeyFingerprint: input.publicKeyFingerprint
    });

    await this.repo.touchDevice(host.id, nowMs);

    return {
      hostDevice: {
        ...host,
        online: true,
        lastSeenAtMs: nowMs
      },
      controllerDevice
    };
  }

  public async revokeDevice(accountId: string, deviceId: string): Promise<readonly string[]> {
    const nowMs = this.now();
    const revoked = await this.repo.revokeDevice(deviceId, accountId, nowMs);
    if (!revoked) {
      throw new NotFoundError("device_not_found", "Dispositivo no encontrado o ya revocado.");
    }
    return this.repo.revokeActiveWanSessionsForDevice(deviceId, nowMs);
  }
}
