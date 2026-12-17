import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { chat } from "./chat.controller.js";

const router = Router();

router.use(authenticate);
router.post("/", chat);

export default router;
