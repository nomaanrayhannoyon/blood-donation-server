import { Router } from "express";

import { authenticate, requireRole } from "../../middleware/authenticate.js";
import { charts, stats } from "./volunteer.controller.js";

const router = Router();

router.use(authenticate);
router.use(requireRole("admin", "volunteer"));

router.get("/stats", stats);
router.get("/charts", charts);

export default router;
