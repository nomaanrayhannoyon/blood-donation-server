import { Router } from "express";

import { authenticate, requireRole } from "../../middleware/authenticate.js";
import {
  createRequest,
  deleteMine,
  donate,
  getRequest,
  listAll,
  listMine,
  listPublic,
  manageStatus,
  updateMine,
} from "./donation.controller.js";

const router = Router();

// Public: only pending requests are returned by the service.
router.get("/", listPublic);

router.use(authenticate);

router.post("/", requireRole("donor"), createRequest);
router.get("/mine", listMine);
router.patch("/mine/:id", updateMine);
router.delete("/mine/:id", deleteMine);

// Donating claims a pending request; only donors may do this.
router.post("/:id/donate", requireRole("donor"), donate);

// Volunteers and admins can view/filter every request; only status is manageable.
router.get("/all", requireRole("admin", "volunteer"), listAll);

// Status management of any request is reserved for admin/volunteer roles.
router.patch("/:id/status", requireRole("admin", "volunteer"), manageStatus);

router.get("/:id", getRequest);

export default router;
