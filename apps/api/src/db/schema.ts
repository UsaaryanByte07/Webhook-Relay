import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// PostgreSQL Enum for Event Lifecycle
export const eventStatusEnum = pgEnum("event_status", [
  "pending",
  "retrying",
  "delivered",
  "dead_letter",
]);

// Endpoints Table (Where incoming webhooks should be forwarded)
export const endpoints = pgTable("endpoints", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  targetUrl: text("target_url").notNull(),
  secret: text("secret").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// Events Table (Every verified incoming webhook payload)
export const events = pgTable(
  "events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => endpoints.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    headers: jsonb("headers").$type<Record<string, string>>().notNull(),
    status: eventStatusEnum("status").notNull().default("pending"),
    attemptsCount: integer("attempts_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("idx_events_endpoints_created").on(table.endpointId, table.createdAt),
    index("idx_events_created_at").on(table.createdAt),
    uniqueIndex("uq_events_endpoint_idempotency").on(
      table.endpointId,
      table.idempotencyKey,
    ),
  ],
);

// Delivery Attempts Table (Audit log of every HTTP try made by the BullMQ worker)
export const deliveryAttempts = pgTable(
  "delivery_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    attemptsNumber: integer("attempt_number").notNull(),
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    errorMessage: text("error_message"),
    latencyMs: integer("latency_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("idx_delivery_attempts_event_created").on(
      table.eventId,
      table.createdAt,
    ),
  ],
);

// Inferred Typescript Types
export type Endpoint = typeof endpoints.$inferSelect;
export type NewEndpoint = typeof endpoints.$inferInsert;

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;

export type DeliveryAttempt = typeof deliveryAttempts.$inferSelect;
export type NewDeliveryAttempt = typeof deliveryAttempts.$inferInsert;
