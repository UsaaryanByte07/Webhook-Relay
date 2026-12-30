import { describe, expect, it } from 'vitest';
import {
  createEndpointSchema,
  endpointIdParamSchema,
} from './endpoint.js';
import {
  idempotencyKeySchema,
  ingestEndpointParamSchema,
} from './ingest.js';
import { updateMockTargetModeSchema } from './mock-target.js';

const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000';

describe('createEndpointSchema', () => {
  it('accepts valid input and trims surrounding whitespace', () => {
    const result = createEndpointSchema.safeParse({
      name: '  Stripe Orders  ',
      targetUrl: '  https://api.example.com/webhooks  ',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        name: 'Stripe Orders',
        targetUrl: 'https://api.example.com/webhooks',
      });
    }
  });

  it('strips unknown fields like secret and id to prevent mass assignment', () => {
    const result = createEndpointSchema.safeParse({
      name: 'Payments Hook',
      targetUrl: 'http://localhost:4000/mock-target',
      secret: 'whsec_attacker_chosen_secret',
      id: VALID_UUID,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        name: 'Payments Hook',
        targetUrl: 'http://localhost:4000/mock-target',
      });
      expect('secret' in result.data).toBe(false);
      expect('id' in result.data).toBe(false);
    }
  });

  it.each(['a', '   ', 'x'.repeat(101)])(
    'rejects invalid endpoint name "%s"',
    (badName) => {
      const result = createEndpointSchema.safeParse({
        name: badName,
        targetUrl: 'https://api.example.com/webhooks',
      });

      expect(result.success).toBe(false);
    },
  );

  it.each([
    'not-a-url',
    'javascript:alert(1)',
    'ftp://files.example.com/webhook',
    'file:///etc/passwd',
  ])('rejects malformed or non-HTTP(S) targetUrl "%s"', (badUrl) => {
    const result = createEndpointSchema.safeParse({
      name: 'Valid Name',
      targetUrl: badUrl,
    });

    expect(result.success).toBe(false);
  });
});

describe('UUID param schemas', () => {
  it('accepts valid UUIDs in endpointIdParamSchema and ingestEndpointParamSchema', () => {
    expect(endpointIdParamSchema.safeParse({ id: VALID_UUID }).success).toBe(true);
    expect(
      ingestEndpointParamSchema.safeParse({ endpointId: VALID_UUID }).success,
    ).toBe(true);
  });

  it('rejects non-UUID values in route params', () => {
    expect(endpointIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
    expect(
      ingestEndpointParamSchema.safeParse({ endpointId: '12345' }).success,
    ).toBe(false);
  });
});

describe('idempotencyKeySchema', () => {
  it('trims and accepts valid idempotency keys between 1 and 255 characters', () => {
    const result = idempotencyKeySchema.safeParse('  evt_order_12345  ');

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toBe('evt_order_12345');
    }

    expect(idempotencyKeySchema.safeParse('k'.repeat(255)).success).toBe(true);
  });

  it.each(['', '   ', 'k'.repeat(256)])(
    'rejects empty, whitespace-only, or >255-char idempotency key',
    (badKey) => {
      expect(idempotencyKeySchema.safeParse(badKey).success).toBe(false);
    },
  );
});

describe('updateMockTargetModeSchema', () => {
  it.each(['200', '500', '400'] as const)(
    'accepts valid mock target mode "%s"',
    (mode) => {
      const result = updateMockTargetModeSchema.safeParse({ mode });
      expect(result.success).toBe(true);
    },
  );

  it('rejects unsupported status modes and wrong types', () => {
    expect(updateMockTargetModeSchema.safeParse({ mode: '404' }).success).toBe(false);
    expect(updateMockTargetModeSchema.safeParse({ mode: 200 }).success).toBe(false);
  });
});