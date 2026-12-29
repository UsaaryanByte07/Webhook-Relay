import { z } from "zod";

export const MOCK_TARGET_MODE = {
  SUCCESS: "200",
  SERVER_ERROR: "500",
  CLIENT_ERROR: "400",
} as const;

export const mockTargetModeSchema = z.enum([
  MOCK_TARGET_MODE.SUCCESS,
  MOCK_TARGET_MODE.SERVER_ERROR,
  MOCK_TARGET_MODE.CLIENT_ERROR,
]);

export const updateMockTargetModeSchema = z.object({
  mode: mockTargetModeSchema,
});

export type MockTargetMode = z.infer<typeof mockTargetModeSchema>;
export type UpdateMockTargetModeInput = z.infer<
  typeof updateMockTargetModeSchema
>;

export interface MockTargetModeResponse {
  mode: MockTargetMode;
}

export interface MockTargetReceivedResponse {
  received: true;
  mode: typeof MOCK_TARGET_MODE.SUCCESS;
  receivedAt: string;
}
