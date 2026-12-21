import { Router } from "express";

import { submit } from "./contact.controller.js";

const router = Router();

// Public, but rate limited at the app level via rateLimits.contact.
router.post("/", submit);

export default router;
