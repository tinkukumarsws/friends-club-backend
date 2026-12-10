import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client.ts';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/* ---------- converters: any error -> ApiError ---------- */

const fromZod = (error) =>
  new ApiError(422, 'Validation failed', {
    errors: error.issues.map((issue) => ({
      field: issue.path.join('.') || null,
      message: issue.message,
    })),
  });

// Which column(s) a unique-constraint error is about.
const fieldsFromTarget = (meta) => {
  const cause = meta?.driverAdapterError?.cause;
  const target = meta?.target ?? cause?.constraint?.fields;
  if (Array.isArray(target)) return target;
  if (typeof target === 'string') return [target];

  // Driver adapters (Prisma 7) only give the index name, e.g. "users_username_key".
  // Postgres names unique indexes <table>_<column(s)>_key.
  const index = cause?.constraint?.index;
  if (index && cause?.table) {
    const columns = index.replace(new RegExp(`^${cause.table}_`), '').replace(/_key$/, '');
    if (columns && columns !== index) return [columns];
  }
  return [];
};

// DB column -> API field name, so clients can attach the error to the right input ("pan_no" -> "panNo").
const toFieldName = (column) => column.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const humanize = (field) => {
  const text = field.replace(/([A-Z])/g, ' $1').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// https://www.prisma.io/docs/orm/reference/error-reference
const fromPrismaKnown = (error) => {
  // P1xxx = can't reach / log in to the database (driver adapters report these as known errors).
  if (error.code?.startsWith('P1')) {
    return new ApiError(503, 'Database is unavailable. Please try again later.');
  }
  switch (error.code) {
    case 'P2002': {
      const fields = fieldsFromTarget(error.meta).map(toFieldName);
      const label = fields.length ? fields.map(humanize).join(', ') : 'Value';
      return ApiError.conflict(`${label} already exists`, {
        code: 'DUPLICATE',
        errors: fields.map((field) => ({ field, message: `${humanize(field)} already exists` })),
      });
    }
    case 'P2025':
      return ApiError.notFound(error.meta?.cause || 'Record not found');
    case 'P2003':
      return ApiError.conflict('This record is linked to other data and cannot be changed', { code: 'FOREIGN_KEY' });
    case 'P2000':
      return ApiError.badRequest('A value is too long for its field');
    default:
      return null;
  }
};

/** Known error -> ApiError, or null for unexpected ones. Also used by bulk import to report each row. */
export const toApiError = (error) => {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) return fromZod(error);

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const converted = fromPrismaKnown(error);
    if (converted) return converted;
  }
  if (error instanceof Prisma.PrismaClientValidationError) {
    return ApiError.badRequest('Invalid data sent to the database');
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new ApiError(503, 'Database is unavailable. Please try again later.');
  }

  // body-parser errors
  if (error.type === 'entity.parse.failed') return ApiError.badRequest('Malformed JSON in request body', { code: 'INVALID_JSON' });
  if (error.type === 'entity.too.large') return new ApiError(413, 'Request body is too large');

  // Unknown / programming error
  return null;
};

/* ---------- the handler ---------- */

/**
 * Global error handler: the single place errors become responses.
 *   { success: false, message, code, errors?, stack? }
 * Expected errors keep their message; unexpected ones are logged and hidden in production.
 */
// eslint-disable-next-line no-unused-vars -- Express needs 4 args to treat this as an error handler
export const errorHandler = (error, req, res, next) => {
  const apiError = toApiError(error);
  const statusCode = apiError?.statusCode ?? 500;

  if (statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl}`, error);
  } else if (env.isDevelopment) {
    logger.debug(`${req.method} ${req.originalUrl} -> ${statusCode} ${apiError.message}`);
  }

  const body = {
    success: false,
    message: apiError?.message ?? (env.isProduction ? 'Something went wrong. Please try again.' : error.message),
    code: apiError?.code ?? 'INTERNAL_ERROR',
    ...(apiError?.errors && { errors: apiError.errors }),
    ...(!env.isProduction && statusCode >= 500 && { stack: error.stack }),
  };

  res.status(statusCode).json(body);
};
