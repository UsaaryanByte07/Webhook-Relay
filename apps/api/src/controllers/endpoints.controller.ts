import { randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import { desc, eq } from "drizzle-orm";
import {
  createEndpointSchema,
  endpointIdParamSchema,
  type EndpointDTO,
} from "@webhook-relay/shared";
import { db } from "../db/index.js";
import { endpoints, type Endpoint } from "../db/schema.js";
import { AppError } from "../utils/app-error.js";

const generateWebhookSecret = (): string => {
  return `whsec_${randomBytes(32).toString("hex")}`;
};

// Maps Drizzle DB row (Date Timestamps) into the JSON API contract (ISO strings).
const toEndpointDTO = (row: Endpoint): EndpointDTO => {
  return {
    id: row.id,
    name: row.name,
    targetUrl: row.targetUrl,
    secret: row.secret,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
};

// POST /endpoints : Creates a new webhook endpoint with a server-generated HMAC secret.
export const createEndpoint: RequestHandler<
  Record<string, never>,
  { endpoint: EndpointDTO }
> = async (req, res, next) => {
  try {
    const parsed = createEndpointSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(parsed.error);
    }

    const [created] = await db
      .insert(endpoints)
      .values({
        name: parsed.data.name,
        targetUrl: parsed.data.targetUrl,
        secret: generateWebhookSecret(),
      })
      .returning();

    if (!created) {
      throw new AppError(
        500,
        "ENDPOINT_CREATE_FAILED",
        "Failed to create endpoint",
        false,
      );
    }

    return res.status(201).json({ endpoint: toEndpointDTO(created) });
  } catch (err) {
    return next(err);
  }
};

// GET /endpoints : Lists all registered endpoints, newest first.
export const listEndpoints: RequestHandler<
  Record<string, never>,
  { endpoints: EndpointDTO[] }
> = async (_req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(endpoints)
      .orderBy(desc(endpoints.createdAt));

    return res.status(200).json({
      endpoints: rows.map(toEndpointDTO),
    });
  } catch (err) {
    return next(err);
  }
};

// DELETE /endpoints/:id : Deletes an endpoint by UUID (cascades to its events & delivery_attempts in Postgres).
export const deleteEndpoint: RequestHandler<
  { id: string },
  { deletedId: string }
> = async (req, res, next) => {
  try {
    const parsed = endpointIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      return next(parsed.error);
    }

    const [deleted] = await db
      .delete(endpoints)
      .where(eq(endpoints.id, parsed.data.id))
      .returning({ id: endpoints.id });

    if (!deleted) {
      throw new AppError(
        404,
        "ENDPOINT_NOT_FOUND",
        `Endpoint with id '${parsed.data.id}' was not found`,
      );
    }

    return res.status(200).json({ deletedId: deleted.id });
  } catch (err) {
    return next(err);
  }
};
