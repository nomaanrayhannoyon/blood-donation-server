import { Router } from "express";

import { publicStats } from "./stats.controller.js";

const router = Router();

router.get("/", publicStats);

export default router;
