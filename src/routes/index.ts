import { Router } from "express";

import adminRoutes from "../modules/admin/admin.routes.js";
import chatRoutes from "../modules/chat/chat.routes.js";
import donationRoutes from "../modules/donation/donation.routes.js";
import fundingRoutes from "../modules/funding/funding.routes.js";
import healthRoutes from "../modules/health/health.routes.js";
import userRoutes from "../modules/user/user.routes.js";

const router = Router();

router.use("/health", healthRoutes);
router.use("/users", userRoutes);
router.use("/donations", donationRoutes);
router.use("/funding", fundingRoutes);
router.use("/admin", adminRoutes);
router.use("/chat", chatRoutes);

export default router;
