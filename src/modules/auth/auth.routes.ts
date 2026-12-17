import { Router } from "express";

import { authenticate, requireRole } from "../../middleware/authenticate.js";
import { getMe } from "../user/user.controller.js";
import { adminOnly, issueToken } from "./auth.controller.js";

const router = Router();

/** Session cookie -> short-lived access JWT. */
router.post("/token", issueToken);

/** Works with either a Better Auth session cookie or a Bearer JWT. */
router.get("/me", authenticate, getMe);

/** Example protected route demonstrating role-based authorization. */
router.get("/admin-only", authenticate, requireRole("admin"), adminOnly);

export default router;
