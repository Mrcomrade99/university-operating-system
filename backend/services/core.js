import mongoose from 'mongoose';
import { AuditLog, Notification, Setting } from '../models/index.js';
import { logger } from '../utils/logger.js';

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

/**
 * Runs fn(session) inside a MongoDB transaction. The driver's withTransaction retries on
 * TransientTransactionError / UnknownTransactionCommitResult (write conflicts under concurrency),
 * so callers get either a full commit or nothing.
 */
export async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' }
    );
    return result;
  } finally {
    await session.endSession();
  }
}

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

/** Pull the audit context (actor, IP, request ID) from an Express request. */
export const auditCtx = (req) => ({
  actor: req.user?.id ?? null,
  actorRole: req.user?.role ?? null,
  actorLabel: req.user?.rollNumber ?? null,
  ip: req.ip,
  requestId: req.id
});

/**
 * Append an audit record. Pass a session to make the record part of the same transaction
 * (so a rolled-back operation leaves no audit trace of a change that never happened).
 */
export async function audit(ctx, { action, entityType = null, entityId = null, previous = null, next = null, meta = null, outcome = 'success' }, session) {
  const doc = {
    ...ctx,
    action,
    entityType,
    entityId: entityId ? String(entityId) : null,
    previous,
    next,
    meta,
    outcome
  };
  try {
    await AuditLog.create([doc], session ? { session } : {});
  } catch (err) {
    if (session) throw err; // inside a transaction the caller must know
    logger.error({ err, action }, 'Failed to write audit log');
  }
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export async function notify(users, { type, title, message, link = null, dedupeKey = null }, session) {
  const list = (Array.isArray(users) ? users : [users]).filter(Boolean);
  if (!list.length) return;
  const docs = list.map((u) => ({ user: u, type, title, message, link, dedupeKey: dedupeKey ? `${dedupeKey}` : null }));
  try {
    await Notification.insertMany(docs, { ordered: false, ...(session ? { session } : {}) });
  } catch (err) {
    if (err?.code === 11000 || err?.writeErrors?.every?.((e) => e.code === 11000)) return; // dedupe hit
    if (session) throw err;
    logger.error({ err, type }, 'Failed to create notifications');
  }
}

/* ------------------------------------------------------------------ */
/* Settings & Registration Clock                                       */
/* ------------------------------------------------------------------ */

export const SETTING_DEFAULTS = Object.freeze({
  maxCreditHours: 18,
  /** ISO string or null. When set, registration window & slot checks use this instead of real time. */
  registrationClock: null,
  /** Students may drop until the window closes. */
  allowDropAfterWindow: false
});

let cache = null;
let cacheAt = 0;
const TTL_MS = 3000;

export async function getSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < TTL_MS) return cache;
  const rows = await Setting.find({}).lean();
  const merged = { ...SETTING_DEFAULTS };
  for (const r of rows) merged[r.key] = r.value;
  cache = merged;
  cacheAt = Date.now();
  return merged;
}

export async function setSetting(key, value, userId) {
  if (!(key in SETTING_DEFAULTS)) throw new Error(`Unknown setting ${key}`);
  await Setting.updateOne({ key }, { $set: { value, updatedBy: userId } }, { upsert: true });
  cache = null;
}

export function invalidateSettingsCache() {
  cache = null;
}

/** The time used for registration windows and slots. Exams, payments and tokens always use real time. */
export async function registrationNow() {
  const s = await getSettings();
  if (s.registrationClock) {
    const d = new Date(s.registrationClock);
    if (!Number.isNaN(d.getTime())) return { now: d, simulated: true };
  }
  return { now: new Date(), simulated: false };
}
