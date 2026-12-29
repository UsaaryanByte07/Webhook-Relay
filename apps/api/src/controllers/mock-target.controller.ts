import type { NextFunction, Request, Response } from "express";
import {
  MOCK_TARGET_MODE,
  updateMockTargetModeSchema,
  type ApiErrorResponse,
  type MockTargetMode,
  type MockTargetModeResponse,
  type MockTargetReceivedResponse,
} from "@webhook-relay/shared";

/**
 * In-memory fault-injection state for local testing and the live portfolio demo.
 * Trade-off: resets on server restart/spin-down and is not shared across multiple
 * server instances (in horizontally scaled production systems, store this in Redis/DB).
 */
let currentMode: MockTargetMode = MOCK_TARGET_MODE.SUCCESS;

/**
 * Simulates a downstream customer webhook receiver.
 * Responds according to `currentMode` so BullMQ retries (500) and
 * immediate permanent failures (400) can be exercised on demand.
 */
export const receiveMockWebhook = (
  _req: Request,
  res: Response<MockTargetReceivedResponse | ApiErrorResponse>,
): void => {
  console.info("[mock-target] webhook received", { mode: currentMode });

  switch (currentMode) {
    case MOCK_TARGET_MODE.SUCCESS:
      res.status(200).json({
        received: true,
        mode: MOCK_TARGET_MODE.SUCCESS,
        receivedAt: new Date().toISOString(),
      });
      return;

    case MOCK_TARGET_MODE.SERVER_ERROR:
      res.status(500).json({
        error: {
          code: "MOCK_TARGET_SERVER_ERROR",
          message: "Simulated transient 500 failure from mock target",
        },
      });
      return;

    case MOCK_TARGET_MODE.CLIENT_ERROR:
      res.status(400).json({
        error: {
          code: "MOCK_TARGET_CLIENT_ERROR",
          message: "Simulated permanent 400 failure from mock target",
        },
      });
      return;

    default: {
      const exhaustiveCheck: never = currentMode;
      throw new Error(`Unhandled mock target mode: ${String(exhaustiveCheck)}`);
    }
  }
};

/**
 * Returns the currently active mock-target response mode.
 */
export const getMockTargetMode = (
  _req: Request,
  res: Response<MockTargetModeResponse>,
): void => {
  res.status(200).json({ mode: currentMode });
};

/**
 * Switches the mock-target response mode ('200' | '500' | '400').
 */
export const setMockTargetMode = (
  req: Request,
  res: Response<MockTargetModeResponse>,
  next: NextFunction,
): void => {
  const parsedBody = updateMockTargetModeSchema.safeParse(req.body);
  if (!parsedBody.success) {
    next(parsedBody.error);
    return;
  }

  const previousMode = currentMode;
  currentMode = parsedBody.data.mode;

  console.info("[mock-target] mode updated", {
    previousMode,
    nextMode: currentMode,
  });

  res.status(200).json({ mode: currentMode });
};
