import { Redis } from 'ioredis';
import type { RedisOptions } from 'ioredis';

export type RedisConnectionRole = 'queue' | 'worker';

export function getRedisConnectionOptions(
  role: RedisConnectionRole,
): RedisOptions {
  const rawUrl = process.env.REDIS_URL;

  if (!rawUrl) {
    throw new Error(
      'Missing REDIS_URL environment variable. Check apps/api/.env.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(
      'Invalid REDIS_URL format. Expected redis:// or rediss:// URL.',
    );
  }

  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error(
      `Unsupported REDIS_URL protocol "${parsed.protocol}". Expected "redis:" or "rediss:".`,
    );
  }

  const port = parsed.port ? Number(parsed.port) : 6379;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('Invalid port in REDIS_URL.');
  }

  return {
    host: parsed.hostname,
    port,
    ...(parsed.username
      ? { username: decodeURIComponent(parsed.username) }
      : {}),
    ...(parsed.password
      ? { password: decodeURIComponent(parsed.password) }
      : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: role === 'worker' ? null : 3,
  };
}

/**
 * Creates a dedicated ioredis client instance for BullMQ (required in BullMQ v6 + native ESM).
 */
export function createRedisConnection(role: RedisConnectionRole): Redis {
  const client = new Redis(getRedisConnectionOptions(role));

  client.on('error', (error: Error) => {
    console.error(`[redis:${role}] connection error`, {
      message: error.message,
    });
  });

  return client;
}