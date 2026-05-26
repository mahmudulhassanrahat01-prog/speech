import { Router, type IRouter } from "express";
import healthRouter from "./health";
import voiceoverRouter from "./voiceover";

const router: IRouter = Router();

router.use(healthRouter);
router.use(voiceoverRouter);

export default router;
