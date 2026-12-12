import { env } from '../config/env.js';
import { CSRF_COOKIE, issueCsrfCookie } from '../middleware/auth.js';
import { User } from '../models/index.js';
import * as auth from '../services/authService.js';
import { auditCtx, registrationNow } from '../services/core.js';
import { ok } from '../utils/respond.js';

const REFRESH_COOKIE = 'uos_rt';
const refreshCookieOpts = (expires) => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api/auth', // sent only to auth endpoints
  ...(expires ? { expires } : {})
});

export async function login(req, res) {
  const result = await auth.login(req.body, auditCtx(req));
  res.cookie(REFRESH_COOKIE, result.refresh.raw, refreshCookieOpts(result.refresh.expiresAt));
  issueCsrfCookie(res);
  ok(res, { user: result.user, accessToken: result.accessToken });
}

export async function refresh(req, res) {
  const result = await auth.refresh(req.cookies?.[REFRESH_COOKIE], auditCtx(req));
  res.cookie(REFRESH_COOKIE, result.refresh.raw, refreshCookieOpts(result.refresh.expiresAt));
  ok(res, { user: result.user, accessToken: result.accessToken });
}

export async function logout(req, res) {
  await auth.logout(req.cookies?.[REFRESH_COOKIE], auditCtx(req));
  res.clearCookie(REFRESH_COOKIE, refreshCookieOpts());
  res.clearCookie(CSRF_COOKIE, { path: '/' });
  ok(res, { loggedOut: true });
}

/** Issues a CSRF cookie for the SPA on first load (needed before /refresh restores a session). */
export function csrf(_req, res) {
  issueCsrfCookie(res);
  ok(res, { issued: true });
}

export async function me(req, res) {
  const user = await User.findById(req.user.id).lean();
  const clock = await registrationNow();
  ok(res, { user: auth.publicUser(user), registrationClock: clock.simulated ? clock.now : null });
}
