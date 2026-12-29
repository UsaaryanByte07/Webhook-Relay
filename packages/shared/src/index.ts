// Runtime Constants for Event Status
export const EVENT_STATUS = {
  PENDING: "pending",
  RETRYING: "retrying",
  DELIVERED: "delivered",
  FAILED: "failed",
} as const;

// Compile Time Union Type for Event Status
export type EventStatus = (typeof EVENT_STATUS)[keyof typeof EVENT_STATUS];

export * from "./schemas/endpoint.js";
export * from "./schemas/error.js";
export * from "./schemas/ingest.js";
export * from "./schemas/mock-target.js";
