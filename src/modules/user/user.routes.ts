import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { getMe, listDonors, updateMe } from "./user.controller.js";

const router = Router();

// Public donor directory: only contact-safe fields are selected by the service.
router.get("/donors", listDonors);

// Profile routes require an authenticated, non-blocked user.
router.use(authenticate);

router.get("/me", getMe);
router.patch("/me", updateMe);

export default router;
