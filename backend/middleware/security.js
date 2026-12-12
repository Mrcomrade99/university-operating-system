import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

/** Attaches a correlation ID (honours a well-formed incoming X-Request-Id) and echoes it back. */
export function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}

/** Recursively removes keys starting with "$" or containing "." (MongoDB operator injection). */
function scrub(value, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      delete value[key];
    } else {
      value[key] = scrub(value[key], depth + 1);
    }
  }
  return value;
}

export function sanitizeInput(req, _res, next) {
  if (req.body) scrub(req.body);
  if (req.params) scrub(req.params);
  // Express 4 req.query is a getter-backed object; mutate in place.
  if (req.query) scrub(req.query);
  next();
}

const limiterDefaults = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.RATE_LIMIT_DISABLED,
  handler: (req, res, _next, options) =>
    res.status(options.statusCode).json({
      success: false,
      error: { code: 'RATE_LIMITED', message: options.message },
      requestId: req.id
    })
};

/** General API limit per IP. */
export const apiLimiter = rateLimit({ ...limiterDefaults, windowMs: 60_000, limit: 300, message: 'Too many requests, please slow down.' });

/** Login brute-force protection: per IP + identifier. */
export const loginLimiter = rateLimit({
  ...limiterDefaults,
  windowMs: 15 * 60_000,
  limit: 10,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.identifier || '').toLowerCase()}`,
  message: 'Too many login attempts. Try again in 15 minutes.'
});

/** Registration requests per authenticated user — stops scripted hammering on registration day. */
export const registrationLimiter = rateLimit({
  ...limiterDefaults,
  windowMs: 60_000,
  limit: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many registration requests. Wait a minute and try again.'
});

export const paymentLimiter = rateLimit({
  ...limiterDefaults,
  windowMs: 60_000,
  limit: 10,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many payment attempts. Wait a minute and try again.'
});

export const publicVerifyLimiter = rateLimit({
  ...limiterDefaults,
  windowMs: 60_000,
  limit: 30,
  message: 'Too many verification attempts. Wait a minute and try again.'
});
