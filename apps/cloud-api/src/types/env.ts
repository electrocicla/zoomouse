export interface CloudApiEnv {
  readonly DB: D1Database;
  readonly ASSETS_BUCKET: R2Bucket;
  readonly WAN_RELAY_ROOM: DurableObjectNamespace;
  readonly ALLOWED_ORIGINS: string;
  readonly PUBLIC_API_ORIGIN: string;
  readonly JWT_SECRET?: string;
  readonly TURN_URLS?: string;
  readonly TURN_USERNAME?: string;
  readonly TURN_CREDENTIAL?: string;
}

export interface AuthContextVariables {
  authUserId: string;
  authEmail: string;
  authSessionId: string;
}

export interface CloudAppBindings {
  Bindings: CloudApiEnv;
  Variables: AuthContextVariables;
}

export type ClockFn = () => number;
