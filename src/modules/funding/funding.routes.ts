import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import {
  checkout,
  ipn,
  listFunding,
  stats,
  verify,
} from "./funding.controller.js";

const router = Router();

router.get("/", listFunding);
router.get("/stats", stats);
router.post("/ipn", ipn);
router.use(authenticate);
router.post("/checkout", checkout);
router.post("/verify", verify);

export default router;
