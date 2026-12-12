import { badRequest } from '../utils/errors.js';

/**
 * Validates and REPLACES req[part] with the parsed zod output, so controllers only ever see whitelisted,
 * correctly-typed fields. Unknown keys are stripped by default.
 */
export const validate =
  (schema, part = 'body') =>
  (req, _res, next) => {
    const result = schema.safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return next(badRequest('Validation failed', details, 'VALIDATION_ERROR'));
    }
    if (part === 'query') {
      // req.query is a getter in Express 4; redefine it so downstream reads the parsed object.
      Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true });
    } else {
      req[part] = result.data;
    }
    return next();
  };
