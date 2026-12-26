import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import type { ApiErrorResponse } from "@webhook-relay/shared";
import { AppError } from "../utils/app-error.js";

export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof ZodError) {
    const body: ApiErrorResponse = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.issues.map((issue) => ({
          field: issue.path.map(String).join(".") || "body",
          message: issue.message,
        })),
      },
    };
    return res.status(400).json(body);
  }

  if (err instanceof SyntaxError && "status" in err && err.status === 400) {
    const body: ApiErrorResponse = {
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON in request body",
      },
    };
    return res.status(400).json(body);
  }

  if (err instanceof AppError) {
    const body: ApiErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
      },
    };
    return res.status(err.statusCode).json(body);
  }

  console.error("[Unhandled Error]:", err);

  const body: ApiErrorResponse = {
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occured",
    },
  };
  return res.status(500).json(body);
};
