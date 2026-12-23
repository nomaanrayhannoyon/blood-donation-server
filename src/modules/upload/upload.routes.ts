import { Router, type NextFunction, type Request, type Response } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { rateLimits } from "../../middleware/rate-limit.js";
import { uploadAvatar } from "./upload.controller.js";

const router = Router();

/**
 * Registration avatar upload happens before Better Auth issues a session, so
 * anonymous callers are allowed under a tighter rate limit. Authenticated
 * profile edits use the normal upload limit.
 */
const optionalAuthOrPublicLimit = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (req.headers.authorization || req.headers.cookie) {
    authenticate(req, res, next);
    return;
  }
  rateLimits.publicUpload(req, res, next);
};

router.post("/avatar", optionalAuthOrPublicLimit, rateLimits.upload, uploadAvatar);

export default router;
