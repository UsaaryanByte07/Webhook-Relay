import { timeStamp } from "node:console";
import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_REPLAY_TOLERANCE_SECONDS = 300; // 5 minutes

export type WebhookSignatureFailureReason =
  | "missing_headers"
  | "invalid_timestamp"
  | "timestamp_expired"
  | "invalid_signature";

export type WebhookSignatureResult =
  | { ok: true }
  | { ok: false; reason: WebhookSignatureFailureReason };

export interface ComputeWebhookSignatureParams {
  rawBody: Buffer;
  timestamp: string;
  secret: string;
}

export interface VerifyWebhookSignatureParams {
  rawBody: Buffer;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  secret: string;
  nowMs?: number;
  toleranceSeconds?: number;
}

/**
 * Computes HMAC-SHA256 over `${timestamp}.${rawBody}` using raw bytes.
 * Returns a 64-character lowercase hexadecimal digest.
 */
export const computeWebhookSignature = ({
  rawBody,
  timestamp,
  secret,
}: ComputeWebhookSignatureParams): string => {
  const prefix = Buffer.from(`${timestamp}.`, "utf-8");
  const signedPayload = Buffer.concat([prefix, rawBody]);

  return createHmac("sha256", secret).update(signedPayload).digest("hex");
};

/**
 * Verifies a webhook's timestamp replay window and HMAC-SHA256 signature
 * using constant-time comparison.
 */
export const verifyWebhookSignature = ({
  rawBody,
  timestampHeader,
  signatureHeader,
  secret,
  nowMs = Date.now(),
  toleranceSeconds = DEFAULT_REPLAY_TOLERANCE_SECONDS,
}: VerifyWebhookSignatureParams): WebhookSignatureResult => {
  // Fail fast if required headers are missing or empty
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: "missing_headers" };
  }

  // Strict Unix-seconds integer check (rejects "123abc", decimals, negatives, spaces)
  if (!/^\d+$/.test(timestampHeader)) {
    return { ok: false, reason: "invalid_timestamp" };
  }

  const timestampSeconds = Number(timestampHeader);
  if (!Number.isSafeInteger(timestampSeconds)) {
    return { ok: false, reason: "invalid_timestamp" };
  }

  // Enforce +/- tolerance window BEFORE running crypto to save CPU on expired garbage
  const nowSeconds = Math.floor(nowMs / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
    return { ok: false, reason: "timestamp_expired" };
  }

  // Recompute expected HMAC using the exact canonical Buffer format
  const expectedSignature = computeWebhookSignature({
    rawBody,
    timestamp: timestampHeader,
    secret,
  });

  // Constant-time comparison with mandatory length guard
  const expectedBuf = Buffer.from(expectedSignature, "utf-8");
  const receivedBuf = Buffer.from(signatureHeader, "utf-8");

  if (expectedBuf.length !== receivedBuf.length) {
    return { ok: false, reason: "invalid_signature" };
  }

  const isMatch = timingSafeEqual(expectedBuf, receivedBuf);
  return isMatch ? { ok: true } : { ok: false, reason: "invalid_signature" };
};
