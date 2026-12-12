import { AuditLog } from '../models/index.js';

/**
 * Detects suspicious patterns from the append-only audit log. Findings are FLAGS for human review only —
 * nothing here changes accounts or academic records.
 */
export async function securityFindings({ hours = 24 } = {}) {
  const since = new Date(Date.now() - hours * 3_600_000);
  const group = (match, key, threshold) =>
    AuditLog.aggregate([
      { $match: { createdAt: { $gte: since }, ...match } },
      { $group: { _id: key, count: { $sum: 1 }, first: { $min: '$createdAt' }, last: { $max: '$createdAt' }, ips: { $addToSet: '$ip' } } },
      { $match: { count: { $gte: threshold } } },
      { $sort: { count: -1 } },
      { $limit: 50 }
    ]);

  const [failedLogins, failedByIp, registrationBursts, paymentRepeats, adminChanges, forbidden] = await Promise.all([
    group({ action: 'auth.login_failed' }, '$actorLabel', 5),
    group({ action: 'auth.login_failed' }, '$ip', 10),
    group({ action: { $in: ['registration.registered', 'registration.waitlisted', 'registration.rejected'] } }, '$actorLabel', 15),
    group({ action: { $in: ['fee.payment', 'fee.payment_forbidden'] } }, '$actorLabel', 3),
    group({ actorRole: 'admin', action: { $in: ['course.capacity_changed', 'result.mark_corrected', 'user.fee_defaulter_changed', 'settings.registration_clock_changed', 'user.active_changed'] } }, '$actorLabel', 10),
    group({ outcome: 'failure', action: { $in: ['fee.payment_forbidden', 'auth.refresh_reuse_detected'] } }, '$actorLabel', 1)
  ]);

  const flag = (category, severity, rows, describe) => rows.map((r) => ({ category, severity, subject: r._id ?? 'unknown', count: r.count, firstSeen: r.first, lastSeen: r.last, ips: r.ips.filter(Boolean).slice(0, 5), description: describe(r) }));

  const findings = [
    ...flag('Repeated failed logins', 'high', failedLogins, (r) => `${r.count} failed login attempts for "${r._id}"`),
    ...flag('Login failures from one IP', 'high', failedByIp, (r) => `${r.count} failed logins from IP ${r._id}`),
    ...flag('Excessive registration requests', 'medium', registrationBursts, (r) => `${r.count} registration requests by ${r._id}`),
    ...flag('Repeated payment requests', 'medium', paymentRepeats, (r) => `${r.count} payment events by ${r._id}`),
    ...flag('Unusual administrative changes', 'medium', adminChanges, (r) => `${r.count} sensitive admin changes by ${r._id}`),
    ...flag('Possible API abuse', 'high', forbidden, (r) => `${r.count} forbidden payment or token-replay attempts by ${r._id}`)
  ];

  const totals = await AuditLog.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$outcome', count: { $sum: 1 } } }]);
  return {
    windowHours: hours,
    findings,
    totals: Object.fromEntries(totals.map((t) => [t._id, t.count])),
    note: 'Findings are indicators for manual review. No account or academic record is changed automatically.'
  };
}
