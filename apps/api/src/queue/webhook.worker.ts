import { Worker } from "bullmq";
import type { Job } from "bullmq";
import { eq, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import { EVENT_STATUS } from "@webhook-relay/shared";
import { db } from "../db/index.js";
import { deliveryAttempts, endpoints, events } from "../db/schema.js";
import { deliverWebhookRequest } from "../utils/http-delivery.js";
import { createRedisConnection } from "./connection.js";
import { WEBHOOK_QUEUE_NAME } from "./webhook.queue.js";
import type { WebhookJobData, WebhookJobName } from "./webhook.queue.js";

const WORKER_CONCURRENCY = 5;

let webhookWorker: Worker<WebhookJobData, void, WebhookJobName> | null = null;
let workerRedisConnection: Redis | null = null;

const processWebhookJob = async (
  job: Job<WebhookJobData, void, WebhookJobName>,
): Promise<void> => {
  const { eventId } = job.data;
  const attemptNumber = job.attemptsMade + 1;

  // Claim-Check Hydration: fetch event + target endpoint from PostgreSQL
  const [record] = await db
    .select({
      eventId: events.id,
      payload: events.payload,
      status: events.status,
      targetUrl: endpoints.targetUrl,
    })
    .from(events)
    .innerJoin(endpoints, eq(events.endpointId, endpoints.id))
    .where(eq(events.id, eventId))
    .limit(1);

  // Defensive guard: endpoint or event was deleted while the job waited in Redis
  if (!record) {
    console.warn("[worker] event or endpoint not found, skipping job", {
      eventId,
      jobId: job.id,
    });
    return;
  }

  // Idempotency guard: prevent duplicate delivery if a stalled job was re-run
  if (record.status === EVENT_STATUS.DELIVERED) {
    console.info("[worker] event already delivered, skipping job", {
      eventId,
      jobId: job.id,
    });
    return;
  }

  // Execute outbound HTTP POST with 5s timeout & 2KB body cap
  const result = await deliverWebhookRequest({
    targetUrl: record.targetUrl,
    eventId: record.eventId,
    attemptNumber,
    payload: record.payload,
  });

  // Atomically log the attempt and update parent event state
  await db.transaction(async (tx) => {
    await tx.insert(deliveryAttempts).values({
      eventId: record.eventId,
      attemptsNumber: attemptNumber,
      responseStatus: result.responseStatus,
      responseBody: result.responseBody,
      errorMessage: result.errorMessage,
      latencyMs: result.latencyMs,
    });

    await tx
      .update(events)
      .set({
        attemptsCount: sql`${events.attemptsCount} + 1`,
        ...(result.ok ? { status: EVENT_STATUS.DELIVERED } : {}),
        updatedAt: new Date(),
      })
      .where(eq(events.id, record.eventId));
  });

  if (result.ok) {
    console.info("[worker] webhook delivered", {
      eventId: record.eventId,
      attemptNumber,
      responseStatus: result.responseStatus,
      latencyMs: result.latencyMs,
    });
    return;
  }

  // Day 10 will classify 4xx vs 5xx/timeout here and throw for BullMQ backoff retries
  console.warn("[worker] webhook delivery failed", {
    eventId: record.eventId,
    attemptNumber,
    responseStatus: result.responseStatus,
    errorMessage: result.errorMessage,
    latencyMs: result.latencyMs,
  });
};

export const startWebhookWorker = (): Worker<
  WebhookJobData,
  void,
  WebhookJobName
> => {
  if (webhookWorker) {
    return webhookWorker;
  }

  const connection = createRedisConnection("worker");
  const worker = new Worker<WebhookJobData, void, WebhookJobName>(
    WEBHOOK_QUEUE_NAME,
    processWebhookJob,
    {
      connection,
      concurrency: WORKER_CONCURRENCY,
    },
  );

  worker.on("error", (err: Error) => {
    console.error("[worker] BullMQ worker error:", err.message);
  });

  worker.on("failed", (job, err: Error) => {
    console.error("[worker] job failed", {
      jobId: job?.id,
      eventId: job?.data.eventId,
      error: err.message,
    });
  });

  workerRedisConnection = connection;
  webhookWorker = worker;

  console.info(
    `[worker] started listening on queue "${WEBHOOK_QUEUE_NAME}" (concurrency: ${WORKER_CONCURRENCY})`,
  );

  return worker;
};

export const closeWebhookWorker = async (): Promise<void> => {
  if (webhookWorker) {
    // Stops pulling new jobs and waits for in-flight HTTP deliveries to finish
    await webhookWorker.close();
    webhookWorker = null;
  }

  if (workerRedisConnection) {
    try {
      await workerRedisConnection.quit();
    } catch {
      workerRedisConnection.disconnect();
    }
    workerRedisConnection = null;
  }
};
