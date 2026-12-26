import { z } from "zod";

export const createEndpointSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 Characters")
    .max(100, "Name must be at most 100 Characters"),
  targetUrl: z
    .string()
    .trim()
    .url("Target URL must be a Valid URL")
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      },
      { message: "Target URL must use http:// or https://" },
    ),
});

export const endpointIdParamSchema = z.object({
  id: z.string().uuid("Invalid endpoint ID Format"),
});

export type CreateEndpointInput = z.infer<typeof createEndpointSchema>;
export type EndpointIdParams = z.infer<typeof endpointIdParamSchema>;

export interface EndpointDTO {
    id: string;
    name: string;
    targetUrl: string;
    secret: string;
    createdAt: string;
    updatedAt: string;
}