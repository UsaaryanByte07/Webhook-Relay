/**
 * Ambient module augmentation for Express.
 * Extends Express's Request interface so `req.rawBody` is strongly typed
 * across all routes and middleware without using `any` or `@ts-ignore`.
 */
declare global {
  namespace Express {
    interface Request {
      /**
       * Raw, unparsed HTTP request body bytes captured before `express.json()`.
       * Populated only on JSON requests that go through the `verify` callback.
       */
      rawBody?: Buffer;
    }
  }
}

// Turns this file into a TypeScript module, which is required for `declare global`.
// Produces zero JavaScript output at compile time.
export {};