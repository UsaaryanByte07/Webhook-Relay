import { Router, type Router as ExpressRouter } from "express";
import {
    getMockTargetMode,
    receiveMockWebhook,
    setMockTargetMode,
} from "../controllers/mock-target.controller.js";

export const mockTargetRouter: ExpressRouter = Router();

mockTargetRouter.post("/", receiveMockWebhook);
mockTargetRouter.get("/mode", getMockTargetMode);
mockTargetRouter.post("/mode", setMockTargetMode);