export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    isOperational = true,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;

    // Ensures `err instanceof AppError` works reliably after TS compilation
    Object.setPrototypeOf(this, new.target.prototype);

    // Keeps stack traces clean by pointing to where `new AppError(...)` was thrown
    Error.captureStackTrace(this, this.constructor);
  }
}
