import type { ContentfulStatusCode } from "hono/utils/http-status";

export class AppError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: string;

  public constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
  }
}

export class BadRequestError extends AppError {
  public constructor(code: string, message: string) {
    super(400, code, message);
  }
}

export class UnauthorizedError extends AppError {
  public constructor(code = "unauthorized", message = "Autenticación requerida.") {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  public constructor(code = "forbidden", message = "Acceso denegado.") {
    super(403, code, message);
  }
}

export class ProSubscriptionRequiredError extends AppError {
  public constructor() {
    super(
      403,
      "pro_subscription_required",
      "La conexión por Internet requiere Zoomouse Pro. La conexión en red local (LAN) es siempre gratuita."
    );
  }
}

export class NotFoundError extends AppError {
  public constructor(code = "not_found", message = "Recurso no encontrado.") {
    super(404, code, message);
  }
}

export class ConflictError extends AppError {
  public constructor(code = "conflict", message = "Conflicto con un recurso existente.") {
    super(409, code, message);
  }
}
