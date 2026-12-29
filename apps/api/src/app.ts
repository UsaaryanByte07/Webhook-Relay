import express, { type Request, type Response } from "express";
import { sql } from "drizzle-orm";
import { EVENT_STATUS, type EventStatus } from "@webhook-relay/shared";
import { db } from "./db/index.js";
import { endpointRouter } from "./routes/endpoints.routes.js";
import { ingestRouter } from "./routes/ingest.routes.js";
import { mockTargetRouter } from "./routes/mock-target.routes.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { errorHandler } from "./middleware/error-handler.js";

export const createApp = () => {
  const app = express();

  // Body parser (1 MB limit protects against oversized payload DoS)
  // `verify` runs right after the raw TCP chunks are stitched into a Buffer,
  // and right before JSON.parse() runs — preserving exact bytes for HMAC verification.
  app.use(
    express.json({
      limit: "1mb",
      verify(req, _res, buf) {
        if (buf.length > 0) {
          (req as Request).rawBody = buf;
        }
      },
    }),
  );

  // Health check route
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
      console.error("Database health check failed: ", error);

      res.status(503).json({
        status: "error",
        service: "webhook-relay-api",
        database: "disconnected",
        timestamp: new Date().toISOString(),
      });
    }
  });

  // API feature routes
  app.use("/endpoints", endpointRouter);
  app.use("/ingest", ingestRouter);

  // Fault-injection route for local testing and the live portfolio demo.
  // In real production apps, gate this behind an env flag (e.g., Day 13's env.ts).
  app.use('/mock-target', mockTargetRouter);

  // 404 handler (runs only if no route above matched)
  app.use(notFoundHandler);

  // Centralized error hanldler (MUST be LAST)
  app.use(errorHandler);

  return app;
};
