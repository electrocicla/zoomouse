import type { AuthTokens } from "../types/api.ts";

export interface TokenStorage {
  getTokens(): AuthTokens | null;
  setTokens(tokens: AuthTokens): void;
  clearTokens(): void;
}

const STORAGE_KEY = "zoomouse.web.session.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class BrowserTokenStorage implements TokenStorage {
  public getTokens(): AuthTokens | null {
    if (typeof window === "undefined") {
      return null;
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) {
        return null;
      }
      const accessToken =
        typeof parsed["accessToken"] === "string" ? parsed["accessToken"] : "";
      const refreshToken =
        typeof parsed["refreshToken"] === "string" ? parsed["refreshToken"] : "";
      const expiresAt =
        typeof parsed["expiresAt"] === "string" ? parsed["expiresAt"] : null;

      if (!accessToken || !refreshToken) {
        return null;
      }
      return { accessToken, refreshToken, expiresAt };
    } catch {
      return null;
    }
  }

  public setTokens(tokens: AuthTokens): void {
    if (typeof window === "undefined") {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
    } catch {
      // Ignore storage quota or private mode restrictions gracefully.
    }
  }

  public clearTokens(): void {
    if (typeof window === "undefined") {
      return;
    }
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access restrictions gracefully.
    }
  }
}

export class MemoryTokenStorage implements TokenStorage {
  private current: AuthTokens | null = null;

  public getTokens(): AuthTokens | null {
    return this.current;
  }

  public setTokens(tokens: AuthTokens): void {
    this.current = tokens;
  }

  public clearTokens(): void {
    this.current = null;
  }
}
