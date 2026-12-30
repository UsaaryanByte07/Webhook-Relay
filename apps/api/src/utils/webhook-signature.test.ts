import { describe, expect, it } from "vitest";
import {
  computeWebhookSignature,
  DEFAULT_REPLAY_TOLERANCE_SECONDS,
  verifyWebhookSignature,
} from "./webhook-signature.js";

const FIXED_NOW_SECONDS = 1_700_000_000;
const FIXED_NOW_MS = FIXED_NOW_SECONDS * 1000;
const TEST_SECRET = "whsec_test_secret_1234567890abcdef";
const SAMPLE_BODY = Buffer.from(
  '{"event":"payment.captured","amount":50000}',
  "utf-8",
);

describe("computeWebhookSignature", () => {
  it("produces a deterministic 64-character lowercase hex SHA-256 digest", () => {
    const timestamp = String(FIXED_NOW_SECONDS);

    const sig1 = computeWebhookSignature({
      rawBody: SAMPLE_BODY,
      timestamp,
      secret: TEST_SECRET,
    });
    const sig2 = computeWebhookSignature({
      rawBody: SAMPLE_BODY,
      timestamp,
      secret: TEST_SECRET,
    });

    expect(sig1).toBe(sig2);
    expect(sig1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes the signature when even 1 byte of the body or timestamp changes", () => {
    const timestamp = String(FIXED_NOW_SECONDS);
    const original = computeWebhookSignature({
      rawBody: SAMPLE_BODY,
      timestamp,
      secret: TEST_SECRET,
    });

    // Adding a single trailing space changes the raw bytes even though JSON meaning is identical
    const bodyWithSpace = Buffer.from(
      '{"event":"payment.captured","amount":50000} ',
      "utf8",
    );
    const changedBody = computeWebhookSignature({
      rawBody: bodyWithSpace,
      timestamp,
      secret: TEST_SECRET,
    });

    const changedTimestamp = computeWebhookSignature({
      rawBody: SAMPLE_BODY,
      timestamp: String(FIXED_NOW_SECONDS + 1),
      secret: TEST_SECRET,
    });

    expect(changedBody).not.toBe(original);
    expect(changedTimestamp).not.toBe(original);
  });
});

describe("verifyWebhookSignature", () => {
  describe("valid requests", () => {
    it("accepts a valid signature with a current timestamp", () => {
      const timestamp = String(FIXED_NOW_SECONDS);
      const signature = computeWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestamp,
        secret: TEST_SECRET,
      });

      const result = verifyWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestampHeader: timestamp,
        signatureHeader: signature,
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });

      expect(result).toEqual({ ok: true });
    });

    it("accepts timestamps on the exact ±300s tolerance boundaries", () => {
      const pastBoundary = String(
        FIXED_NOW_SECONDS - DEFAULT_REPLAY_TOLERANCE_SECONDS,
      );
      const futureBoundary = String(
        FIXED_NOW_SECONDS + DEFAULT_REPLAY_TOLERANCE_SECONDS,
      );

      const pastResult = verifyWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestampHeader: pastBoundary,
        signatureHeader: computeWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestamp: pastBoundary,
          secret: TEST_SECRET,
        }),
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });
      const futureResult = verifyWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestampHeader: futureBoundary,
        signatureHeader: computeWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestamp: futureBoundary,
          secret: TEST_SECRET,
        }),
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });

      expect(pastResult).toEqual({ ok: true });
      expect(futureResult).toEqual({ ok: true });
    });
  });

  describe("missing headers", () => {
    it("returns missing_headers when timestamp or signature header is missing or empty", () => {
      const validTimestamp = String(FIXED_NOW_SECONDS);
      const validSignature = computeWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestamp: validTimestamp,
        secret: TEST_SECRET,
      });

      expect(
        verifyWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestampHeader: undefined,
          signatureHeader: validSignature,
          secret: TEST_SECRET,
          nowMs: FIXED_NOW_MS,
        }),
      ).toEqual({ ok: false, reason: "missing_headers" });

      expect(
        verifyWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestampHeader: validTimestamp,
          signatureHeader: "",
          secret: TEST_SECRET,
          nowMs: FIXED_NOW_MS,
        }),
      ).toEqual({ ok: false, reason: "missing_headers" });
    });
  });

  describe("invalid timestamps", () => {
    it.each(["not-a-number", "1700000000.5", "-1700000000", " 1700000000 "])(
      'returns invalid_timestamp for malformed timestamp "%s"',
      (badTimestamp) => {
        const result = verifyWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestampHeader: badTimestamp,
          signatureHeader: "a".repeat(64),
          secret: TEST_SECRET,
          nowMs: FIXED_NOW_MS,
        });

        expect(result).toEqual({ ok: false, reason: "invalid_timestamp" });
      },
    );
  });

  describe("replay window enforcement", () => {
    it("rejects a timestamp 1 second past the 5-minute replay window (301s old)", () => {
      const expiredTimestamp = String(
        FIXED_NOW_SECONDS - DEFAULT_REPLAY_TOLERANCE_SECONDS - 1,
      );
      const signature = computeWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestamp: expiredTimestamp,
        secret: TEST_SECRET,
      });

      const result = verifyWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestampHeader: expiredTimestamp,
        signatureHeader: signature,
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });

      expect(result).toEqual({ ok: false, reason: "timestamp_expired" });
    });

    it("rejects a timestamp 1 second beyond the future clock-skew window (+301s)", () => {
      const futureTimestamp = String(
        FIXED_NOW_SECONDS + DEFAULT_REPLAY_TOLERANCE_SECONDS + 1,
      );
      const signature = computeWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestamp: futureTimestamp,
        secret: TEST_SECRET,
      });

      const result = verifyWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestampHeader: futureTimestamp,
        signatureHeader: signature,
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });

      expect(result).toEqual({ ok: false, reason: "timestamp_expired" });
    });
  });

  describe("signature verification failures", () => {
    it("rejects a payload whose raw body was tampered with after signing", () => {
      const timestamp = String(FIXED_NOW_SECONDS);
      const signature = computeWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestamp,
        secret: TEST_SECRET,
      });

      const tamperedBody = Buffer.from(
        '{"event":"payment.captured","amount":50001}',
        "utf8",
      );

      const result = verifyWebhookSignature({
        rawBody: tamperedBody,
        timestampHeader: timestamp,
        signatureHeader: signature,
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });

      expect(result).toEqual({ ok: false, reason: "invalid_signature" });
    });

    it("rejects a signature created with the wrong secret", () => {
      const timestamp = String(FIXED_NOW_SECONDS);
      const signature = computeWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestamp,
        secret: "whsec_completely_different_secret",
      });

      const result = verifyWebhookSignature({
        rawBody: SAMPLE_BODY,
        timestampHeader: timestamp,
        signatureHeader: signature,
        secret: TEST_SECRET,
        nowMs: FIXED_NOW_MS,
      });

      expect(result).toEqual({ ok: false, reason: "invalid_signature" });
    });

    it("returns invalid_signature (without throwing RangeError) for short or non-hex signatures", () => {
      const timestamp = String(FIXED_NOW_SECONDS);

      expect(
        verifyWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestampHeader: timestamp,
          signatureHeader: "short",
          secret: TEST_SECRET,
          nowMs: FIXED_NOW_MS,
        }),
      ).toEqual({ ok: false, reason: "invalid_signature" });

      expect(
        verifyWebhookSignature({
          rawBody: SAMPLE_BODY,
          timestampHeader: timestamp,
          signatureHeader: "z".repeat(64),
          secret: TEST_SECRET,
          nowMs: FIXED_NOW_MS,
        }),
      ).toEqual({ ok: false, reason: "invalid_signature" });
    });
  });
});
