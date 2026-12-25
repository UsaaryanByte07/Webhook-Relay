import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "./db/index.js";
import express, { type Request, type Response } from "express";
import { EVENT_STATUS, type EventStatus } from "@webhook-relay/shared";

const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.get("/health", async (_req: Request, res: Response) => {
  const defaultStatus: EventStatus = EVENT_STATUS.PENDING;

  try {
    await db.execute(sql`SELECT 1`);

    res.status(200).json({
      status: "ok",
      service: "webhook-relay-api",
      database: "connected",
      defaultEventStatus: defaultStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (error: unknown) {
    console.log("Database health check failed", error);

    res.status(503).json({
      status: "error",
      service: "webhook-relay-api",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

app.listen(PORT, () => {
  console.log(`Webhook Relay API Running on http://localhost:${PORT}`);
});
