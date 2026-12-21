import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import {
  cancel,
  checkout,
  fail,
  ipn,
  listFunding,
  stats,
  success,
  verify,
} from "./funding.controller.js";

const router = Router();

router.get("/", listFunding);
router.get("/stats", stats);

// Gateway callbacks are machine-to-machine: they carry no browser session and
// are trusted only after signature/gateway validation inside the service.
router.post("/ipn", ipn);
router.post("/success", success);
router.post("/fail", fail);
router.post("/cancel", cancel);

router.use(authenticate);
router.post("/checkout", checkout);
router.post("/verify", verify);

export default router;
