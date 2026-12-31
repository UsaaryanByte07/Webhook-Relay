import { Queue } from "bullmq";
import type { JobsOptions } from "bullmq";
import type { Redis } from "ioredis";
import { createRedisConnection } from "./connection.js";

export const WEBHOOK_QUEUE_NAME = "webhook-delivery" as const;
export const WEBHOOK_JOB_NAME = "deliver-webhook" as const;

export type WebhookJobName = typeof WEBHOOK_JOB_NAME;

/**
 * Claim-Check payload: we store only the UUID in Redis (36 bytes),
 * never the full webhook headers or JSONB body. Postgres remains
 * the single source of truth.
 */
export interface WebhookJobData {
  eventId: string;
}

const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 4, // 1 initial attempt + 3 retries on transient errors (5xx / timeout)
  backoff: {
    type: "exponential",
    delay: 3_000, // 3s -> 6s -> 12s
  },
  // Mandatory under Redis `noeviction`: prune old finished jobs so 30 MB RAM never fills up
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 500 },
};

let webhookQueueInstance: Queue<WebhookJobData, void, WebhookJobName> | null =
  null;
let webhookQueueConnection: Redis | null = null;

/**
 * Lazily creates and returns the process-wide singleton BullMQ Queue.
 *
 * Why lazy instead of top-level `new Queue(...)`?
 * - Importing a controller in unit tests won't crash if REDIS_URL isn't set
 *   or accidentally open a live TCP connection to Redis.
 * - Still guarantees only ONE Queue connection is created for the whole server.
 */
export const getWebhookQueue = (): Queue<
  WebhookJobData,
  void,
  WebhookJobName
> => {
  if (!webhookQueueInstance) {
    const connection = createRedisConnection("queue");
    const queue = new Queue<WebhookJobData, void, WebhookJobName>(
      WEBHOOK_QUEUE_NAME,
      {
        connection,
        defaultJobOptions: DEFAULT_JOB_OPTIONS,
      },
    );

    // Prevent unhandled EventEmitter 'error' crashes if Redis drops briefly
    queue.on("error", (error: Error) => {
      console.error("[queue] Redis queue error", { message: error.message });
    });

    webhookQueueConnection = connection;
    webhookQueueInstance = queue;
  }

  return webhookQueueInstance;
};

export interface EnqueueWebhookOptions {
  /**
   * Optional custom BullMQ jobId. Defaults to `eventId` for queue-level deduplication.
   * On Day 11 (Replay), we'll pass a fresh jobId like `${eventId}:replay:${Date.now()}`.
   */
  jobId?: string;
}

export const enqueueWebhookDelivery = async (
  eventId: string,
  options?: EnqueueWebhookOptions,
): Promise<string> => {
  const queue = getWebhookQueue();
  const jobId = options?.jobId ?? eventId;

  const job = await queue.add(WEBHOOK_JOB_NAME, { eventId }, { jobId });

  return job.id ?? jobId;
};

/**
 * Gracefully closes the Queue's Redis connection during server shutdown (SIGTERM/SIGINT).
 */
export const closeWebhookQueue = async (): Promise<void> => {
  const queueToClose = webhookQueueInstance;
  const connectionToClose = webhookQueueConnection;

  webhookQueueInstance = null;
  webhookQueueConnection = null;

  if (queueToClose) {
    await queueToClose.close();
  }

  if (connectionToClose) {
    try {
      await connectionToClose.quit();
    } catch {
      connectionToClose.disconnect();
    }
  }
};
