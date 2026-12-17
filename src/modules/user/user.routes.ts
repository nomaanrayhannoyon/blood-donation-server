import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { getMe, updateMe } from "./user.controller.js";

const router = Router();

// Every profile route requires an authenticated, non-blocked user.
router.use(authenticate);

router.get("/me", getMe);
router.patch("/me", updateMe);

export default router;
