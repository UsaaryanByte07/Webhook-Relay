import { z } from "zod";

/**
 * Canonical HTTP header names for incoming signed webhooks.
 * Always lowercase because Node.js / Express normalizes req.headers keys to lowercase.
 */
export const WEBHOOK_HEADERS = {
  SIGNATURE: "x-webhook-signature",
  TIMESTAMP: "x-webhook-timestamp",
};

export const ingestEndpointParamSchema = z.object({
  endpointId: z.string().uuid("Endpoint ID must be a valid UUID"),
});

export type IngestEndpointParams = z.infer<typeof ingestEndpointParamSchema>;

export interface IngestAcceptedResponse {
  eventId: string;
  status: "accepted";
}
