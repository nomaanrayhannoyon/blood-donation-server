import { Router } from "express";

import { authenticate, requireRole } from "../../middleware/authenticate.js";
import { stats } from "./volunteer.controller.js";

const router = Router();

router.use(authenticate);
router.use(requireRole("admin", "volunteer"));

router.get("/stats", stats);

export default router;
