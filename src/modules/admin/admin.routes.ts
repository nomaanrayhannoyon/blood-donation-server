import { Router } from "express";

import { authenticate, requireRole } from "../../middleware/authenticate.js";
import {
  charts,
  listUsers,
  stats,
  updateRole,
  updateStatus,
} from "./admin.controller.js";

const router = Router();

router.use(authenticate);
router.use(requireRole("admin"));

router.get("/stats", stats);
router.get("/charts", charts);
router.get("/users", listUsers);
router.patch("/users/:id/role", updateRole);
router.patch("/users/:id/status", updateStatus);

export default router;
