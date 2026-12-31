import type { IncomingHttpHeaders } from "node:http";
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import {
  EVENT_STATUS,
  WEBHOOK_HEADERS,
  idempotencyKeySchema,
  ingestEndpointParamSchema,
  type IngestResponse,
} from "@webhook-relay/shared";
import { db } from "../db/index.js";
import { endpoints, events } from "../db/schema.js";
import { AppError } from "../utils/app-error.js";
import { verifyWebhookSignature } from "../utils/webhook-signature.js";
import { enqueueWebhookDelivery } from "../queue/webhook.queue.js";

/**
 * Headers that must never be persisted to PostgreSQL event logs.
 */
const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
]);

/**
 * Extracts a single-valued HTTP header.
 * Returns undefined if the header is missing or duplicated (string[]),
 * preventing ambiguous security header smuggling.
 */
const getSingleHeader = (
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined => {
  const value = headers[name];
  return typeof value === "string" ? value : undefined;
};

const parseOptionalIdempotencyKey = (
  headers: IncomingHttpHeaders,
): string | null => {
  const rawHeader = headers[WEBHOOK_HEADERS.IDEMPOTENCY_KEY];

  if (rawHeader === undefined) {
    return null;
  }

  if (Array.isArray(rawHeader)) {
    throw new AppError(
      400,
      "INVALID_IDEMPOTENCY_KEY",
      `Duplicate ${WEBHOOK_HEADERS.IDEMPOTENCY_KEY} headers are not allowed`,
    );
  }

  const parsed = idempotencyKeySchema.safeParse(rawHeader);
  if (!parsed.success) {
    throw new AppError(
      400,
      "INVALID_IDEMPOTENCY_KEY",
      parsed.error.issues[0]?.message ?? "Invalid idempotency key header",
    );
  }

  return parsed.data;
};

/**
 * Converts IncomingHttpHeaders to Record<string, string> matching our
 * Drizzle jsonb column type while stripping sensitive credential headers.
 */
const sanitizeHeaders = (
  headers: IncomingHttpHeaders,
): Record<string, string> => {
  const sanitized: Record<string, string> = {};

  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined || SENSITIVE_HEADERS.has(key)) {
      continue;
    }

    sanitized[key] = Array.isArray(value) ? value.join(", ") : value;
  }

  return sanitized;
};

/**
 * Type guard that safely narrows untrusted JSON to a plain object
 * matching events.payload (Record<string, unknown>) without `as` casts.
 */
const isJsonObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

export const ingestWebhook = async (
  req: Request,
  res: Response<IngestResponse>,
  next: NextFunction,
): Promise<void> => {
  try {
    // Validate :endpointId UUID before touching the database
    const parsedParams = ingestEndpointParamSchema.safeParse(req.params);
    if (!parsedParams.success) {
      next(parsedParams.error);
      return;
    }

    const { endpointId } = parsedParams.data;

    // Ensure raw bytes were captured by express.json({ verify })
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new AppError(
        400,
        "MISSING_RAW_BODY",
        "Request body must be non-empty JSON with Content-Type: application/json",
      );
    }

    // Look up only the columns needed for verification
    const [endpoint] = await db
      .select({
        id: endpoints.id,
        secret: endpoints.secret,
      })
      .from(endpoints)
      .where(eq(endpoints.id, endpointId))
      .limit(1);

    if (!endpoint) {
      throw new AppError(
        404,
        "ENDPOINT_NOT_FOUND",
        "Webhook endpoint not found",
      );
    }

    // Verify timestamp replay window + HMAC-SHA256 signature
    const verification = verifyWebhookSignature({
      rawBody: req.rawBody,
      timestampHeader: getSingleHeader(req.headers, WEBHOOK_HEADERS.TIMESTAMP),
      signatureHeader: getSingleHeader(req.headers, WEBHOOK_HEADERS.SIGNATURE),
      secret: endpoint.secret,
    });

    if (!verification.ok) {
      console.warn(
        `[ingest] Rejected webhook for endpoint ${endpoint.id}: ${verification.reason}`,
      );

      throw new AppError(
        401,
        "INVALID_SIGNATURE",
        "Invalid webhook signature or expired timestamp",
      );
    }

    // Parse optional idempotency key & narrow JSON body AFTER auth passes
    const idempotencyKey = parseOptionalIdempotencyKey(req.headers);

    // Narrow parsed body safely to match events.payload schema type
    const body: unknown = req.body;
    if (!isJsonObject(body)) {
      throw new AppError(
        400,
        "INVALID_PAYLOAD",
        "Webhook payload must be a JSON object",
      );
    }

    // Persist raw event with status 'pending' before acknowledging
    const sanitizedHeaders = sanitizeHeaders(req.headers);

    // Atomic insert-or-ignore using uq_events_endpoint_idempotency
    const [insertedEvent] = await db
      .insert(events)
      .values({
        endpointId: endpoint.id,
        idempotencyKey,
        payload: body,
        headers: sanitizedHeaders,
        status: EVENT_STATUS.PENDING,
        attemptsCount: 0,
      })
      .onConflictDoNothing({
        target: [events.endpointId, events.idempotencyKey],
      })
      .returning({ id: events.id });

    if (!insertedEvent) {
      if (idempotencyKey === null) {
        throw new AppError(
          500,
          "EVENT_PERSIST_FAILED",
          "Failed to persist webhook event",
        );
      }

      console.info("[ingest] duplicate webhook skipped", {
        endpointId: endpoint.id,
        idempotencyKey,
      });

      res.status(200).json({
        status: "duplicate",
        message: "Event already received",
      });
      return;
    }

    try {
      await enqueueWebhookDelivery(insertedEvent.id);
    } catch (queueError: unknown) {
      console.error("[ingest] failed to enqueue webhook after DB persist", {
        eventId: insertedEvent.id,
        endpointId: endpoint.id,
        message:
          queueError instanceof Error
            ? queueError.message
            : "Unknown queue error",
      });

      throw new AppError(
        500,
        "QUEUE_ENQUEUE_FAILED",
        "Webhook was saved but could not be queued for delivery",
      );
    }
    // Return 202 Accepted (background delivery via BullMQ arrives in Week 2)
    res.status(202).json({
      eventId: insertedEvent.id,
      status: "accepted",
    });
  } catch (err) {
    next(err);
  }
};
