import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { forbidden, unauthorized } from '../utils/errors.js';

/**
 * Verifies the short-lived access token from the Authorization header and loads the user from the DB.
 * The role always comes from the database, never from the token payload or request body.
 */
export async function authenticate(req, _res, next) {
  try {
    const header = req.get('authorization') || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'], issuer: 'universityos' });
    } catch (e) {
      throw unauthorized(e.name === 'TokenExpiredError' ? 'Session expired' : 'Invalid token', e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN');
    }
    const user = await User.findById(payload.sub).lean();
    if (!user || !user.isActive) throw unauthorized('Account is not active', 'ACCOUNT_INACTIVE');
    req.user = { id: String(user._id), role: user.role, rollNumber: user.rollNumber, name: user.name, doc: user };
    next();
  } catch (err) {
    next(err);
  }
}

export const requireRole =
  (...roles) =>
  (req, _res, next) =>
    req.user && roles.includes(req.user.role) ? next() : next(forbidden());

/* ---------- CSRF (double-submit) for cookie-authenticated endpoints ---------- */
export const CSRF_COOKIE = 'uos_csrf';

export function issueCsrfCookie(res) {
  const token = crypto.randomBytes(24).toString('base64url');
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false, // must be readable by the SPA to echo back in a header
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/'
  });
  return token;
}

/** Requires X-CSRF-Token header to equal the CSRF cookie (constant-time). */
export function csrfProtect(req, _res, next) {
  const cookie = req.cookies?.[CSRF_COOKIE];
  const header = req.get('x-csrf-token');
  if (!cookie || !header || cookie.length !== header.length) return next(forbidden('CSRF validation failed', 'CSRF_FAILED'));
  const ok = crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(header));
  return ok ? next() : next(forbidden('CSRF validation failed', 'CSRF_FAILED'));
}
