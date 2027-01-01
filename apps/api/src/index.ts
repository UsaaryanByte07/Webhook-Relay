import "dotenv/config";
import { createApp } from "./app.js";
import { pool } from "./db/index.js";
import { closeWebhookQueue } from "./queue/webhook.queue.js";
import {
  closeWebhookWorker,
  startWebhookWorker
} from './queue/webhook.worker.js'

const app = createApp();
const PORT = Number(process.env.PORT) || 4000;

const server = app.listen(PORT, () => {
  console.log(`Webhook Relay API Running on http://localhost:${PORT}`);
  startWebhookWorker();
});

let isShuttingDown = false;

const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.info(`[api] Received ${signal}. Starting graceful shutdown...`);

  try {
    // Stop accepting new HTTP requests and wait for in-flight ones to finish
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });

    // Stop pulling new jobs and finish in-flight deliveries while Postgres is still open
    await closeWebhookWorker();

    // Close BullMQ's Redis connection cleanly
    await closeWebhookQueue();

    // Drain and close PostgreSQL pool connections
    await pool.end();

    console.info("[api] Graceful shutdown complete.");
    process.exit(0);
  } catch (error: unknown) {
    console.error("[api] Error during graceful shutdown", {
      message:
        error instanceof Error ? error.message : "Unknown shutdown error",
    });
    process.exit(1);
  }
};

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
