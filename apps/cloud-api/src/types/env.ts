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
  readonly GOOGLE_PLAY_PACKAGE_NAME?: string;
  readonly GOOGLE_PLAY_PRODUCT_ID?: string;
  readonly GOOGLE_PLAY_BASE_PLAN_ID?: string;
  readonly GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?: string;
  readonly GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL?: string;
  readonly GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY?: string;
  readonly GOOGLE_PLAY_RTDN_TOKEN?: string;
  readonly ALLOW_PREVIEW_PRO_ACTIVATION?: string;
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
