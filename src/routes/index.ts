import { Router } from "express";

import donationRoutes from "../modules/donation/donation.routes.js";
import healthRoutes from "../modules/health/health.routes.js";
import userRoutes from "../modules/user/user.routes.js";

const router = Router();

router.use("/health", healthRoutes);
router.use("/users", userRoutes);
router.use("/donations", donationRoutes);

export default router;
