import { performance } from "node:perf_hooks";

export const DEFAULT_DELIVERY_TIMEOUT_MS = 5_000;
export const MAX_RESPONSE_BODY_BYTES = 2_048;

export interface DeliverWebhookParams {
  targetUrl: string;
  eventId: string;
  attemptNumber: number;
  payload: Record<string, unknown>;
  timeoutMs?: number;
}

export interface HttpDeliveryResult {
  ok: boolean;
  responseStatus: number | null;
  responseBody: string | null;
  errorMessage: string | null;
  latencyMs: number;
}

const readTruncatedBody = async (
  response: Response,
  maxBytes: number,
): Promise<string | null> => {
  if (!response.body) {
    return null;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let result = "";
  let bytesRead = 0;

  try {
    while (bytesRead < maxBytes) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      const remaining = maxBytes - bytesRead;
      const chunk =
        value.byteLength > remaining ? value.subarray(0, remaining) : value;

      bytesRead += chunk.byteLength;
      result += decoder.decode(chunk, { stream: true });
    }

    // Flush any multi-byte UTF-8 character buffered inside TextDecoder
    result += decoder.decode();
    await reader.cancel();
  } catch {
    // Ignore stream cancellation/read errors on broken or abruptly closed responses
  } finally {
    reader.releaseLock();
  }

  return result.length > 0 ? result : null;
};

const formatNetworkError = (err: unknown, timeoutMs: number): string => {
  if (err instanceof Error) {
    if (err.name === "TimeoutError") {
      return `Request timed out after ${timeoutMs}ms`;
    }

    if (err.cause instanceof Error && err.cause.message) {
      return `${err.message}: ${causeMessage(err.cause)}`;
    }

    return err.message;
  }

  return "Unknown network error during webhook delivery";
};

const causeMessage = (cause: Error): string => {
  return cause.message;
};

export const deliverWebhookRequest = async ({
  targetUrl,
  eventId,
  attemptNumber,
  payload,
  timeoutMs = DEFAULT_DELIVERY_TIMEOUT_MS,
}: DeliverWebhookParams): Promise<HttpDeliveryResult> => {
  const startTime = performance.now();

  try {
    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "WebhookRelay/1.0",
        "X-Webhook-Event-Id": eventId,
        "X-Delivery-Attempt": String(attemptNumber),
      },
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    const responseBody = await readTruncatedBody(
      response,
      MAX_RESPONSE_BODY_BYTES,
    );
    const latencyMs = Math.round(performance.now() - startTime);

    return {
      ok: response.ok,
      responseStatus: response.status,
      responseBody,
      errorMessage: null,
      latencyMs,
    };
  } catch (err: unknown) {
    const latencyMs = Math.round(performance.now() - startTime);

    return {
      ok: false,
      responseStatus: null,
      responseBody: null,
      errorMessage: formatNetworkError(err, timeoutMs),
      latencyMs,
    };
  }
};
