import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { RefreshToken, User } from '../models/index.js';
import { unauthorized } from '../utils/errors.js';
import { audit } from './core.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// A real bcrypt hash of a random string. Comparing against it when the user does not exist keeps
// response time similar, so attackers cannot discover valid roll numbers by timing.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

export function signAccessToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.ACCESS_TOKEN_TTL,
    issuer: 'universityos'
  });
}

async function issueRefreshToken(userId, family, meta) {
  const raw = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86_400_000);
  await RefreshToken.create({ user: userId, tokenHash: sha256(raw), family, expiresAt, userAgent: meta.userAgent, ip: meta.ip });
  return { raw, expiresAt };
}

export const publicUser = (u) => ({
  id: String(u._id),
  name: u.name,
  rollNumber: u.rollNumber,
  email: u.email,
  role: u.role,
  semester: u.semester,
  department: u.department,
  program: u.program,
  feeDefaulter: u.feeDefaulter
});

/** Login with roll number OR email. Generic error message to avoid account enumeration. */
export async function login({ identifier, password }, ctx) {
  const id = identifier.trim();
  const query = id.includes('@') ? { email: id.toLowerCase() } : { rollNumber: id.toUpperCase() };
  const user = await User.findOne(query).select('+passwordHash');

  const valid = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !valid) {
    await audit({ ...ctx, actor: user?._id ?? null, actorLabel: id.slice(0, 80) }, { action: 'auth.login_failed', outcome: 'failure', meta: { reason: user ? 'bad_password' : 'unknown_user' } });
    throw unauthorized('Invalid roll number/email or password', 'INVALID_CREDENTIALS');
  }
  if (!user.isActive) {
    await audit({ ...ctx, actor: user._id, actorLabel: user.rollNumber }, { action: 'auth.login_failed', outcome: 'failure', meta: { reason: 'inactive' } });
    throw unauthorized('This account has been deactivated. Contact the administration office.', 'ACCOUNT_INACTIVE');
  }

  user.lastLoginAt = new Date();
  await user.save();
  const refresh = await issueRefreshToken(user._id, crypto.randomUUID(), ctx);
  await audit({ ...ctx, actor: user._id, actorRole: user.role, actorLabel: user.rollNumber }, { action: 'auth.login', entityType: 'User', entityId: user._id });
  return { user: publicUser(user), accessToken: signAccessToken(user), refresh };
}

/**
 * Rotates the refresh token. If a token that was already rotated is presented again (theft/replay),
 * the whole token family is revoked and the user must log in again.
 */
export async function refresh(rawToken, ctx) {
  if (!rawToken) throw unauthorized('No session', 'NO_SESSION');
  const doc = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!doc || doc.expiresAt < new Date()) throw unauthorized('Session expired', 'SESSION_EXPIRED');
  if (doc.revokedAt) {
    await RefreshToken.updateMany({ family: doc.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
    await audit({ ...ctx, actor: doc.user }, { action: 'auth.refresh_reuse_detected', outcome: 'failure', entityType: 'User', entityId: doc.user });
    throw unauthorized('Session is no longer valid', 'SESSION_REVOKED');
  }
  const user = await User.findById(doc.user);
  if (!user || !user.isActive) throw unauthorized('Account is not active', 'ACCOUNT_INACTIVE');

  const next = await issueRefreshToken(user._id, doc.family, ctx);
  // Conditional update so two parallel refreshes cannot both rotate the same token.
  const rotated = await RefreshToken.updateOne({ _id: doc._id, revokedAt: null }, { $set: { revokedAt: new Date(), replacedBy: sha256(next.raw) } });
  if (rotated.modifiedCount !== 1) {
    await RefreshToken.deleteOne({ tokenHash: sha256(next.raw) });
    throw unauthorized('Session is no longer valid', 'SESSION_REVOKED');
  }
  return { user: publicUser(user), accessToken: signAccessToken(user), refresh: next };
}

export async function logout(rawToken, ctx) {
  if (!rawToken) return;
  const doc = await RefreshToken.findOneAndUpdate({ tokenHash: sha256(rawToken), revokedAt: null }, { $set: { revokedAt: new Date() } });
  if (doc) await audit({ ...ctx, actor: doc.user }, { action: 'auth.logout', entityType: 'User', entityId: doc.user });
}
