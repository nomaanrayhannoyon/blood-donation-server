import type { NextFunction, Request, Response } from "express";

import { ApiError } from "../utils/api-error.js";

export function notFound(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  next(ApiError.notFound(`Route ${req.originalUrl} not found`));
}
