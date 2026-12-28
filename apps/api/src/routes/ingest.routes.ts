import { Router, type Router as ExpressRouter } from "express";
import { ingestWebhook } from "../controllers/ingest.controller.js";

export const ingestRouter: ExpressRouter = Router();

ingestRouter.post("/:endpointId", ingestWebhook);
