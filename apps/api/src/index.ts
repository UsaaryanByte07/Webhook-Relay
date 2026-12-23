import express, { type Request, type Response } from "express";
import { EVENT_STATUS, type EventStatus } from "@webhook-relay/shared";

const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.get("/health", (_req: Request, res: Response) => {
  const defaultStatus: EventStatus = EVENT_STATUS.PENDING;

  res.status(200).json({
    status: "ok",
    service: "webhook-relay-api",
    defaultEventStatus: defaultStatus,
    timestamp: new Date().toISOString(),
  });
});

app.listen(PORT, () => {
    console.log(`Webhook Relay API Running on http://localhost:${PORT}`);
});