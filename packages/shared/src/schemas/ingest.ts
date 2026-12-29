import { z } from "zod";

/**
 * Canonical HTTP header names for incoming signed webhooks.
 * Always lowercase because Node.js / Express normalizes req.headers keys to lowercase.
 */
export const WEBHOOK_HEADERS = {
  SIGNATURE: "x-webhook-signature",
  TIMESTAMP: "x-webhook-timestamp",
  IDEMPOTENCY_KEY: "x-idempotency-key",
} as const;

export const ingestEndpointParamSchema = z.object({
  endpointId: z.string().uuid("Endpoint ID must be a valid UUID"),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1, "Idempotency key cannot be empty")
  .max(255, "Idempotency key must be at most 255 characters");

export type IngestEndpointParams = z.infer<typeof ingestEndpointParamSchema>;

export interface IngestAcceptedResponse {
  eventId: string;
  status: "accepted";
}

export interface IngestDuplicateResponse {
  status: 'duplicate';
  message: string;
}

export type IngestResponse = IngestAcceptedResponse | IngestDuplicateResponse;