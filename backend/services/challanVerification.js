import crypto from 'node:crypto';

/** Possible public verification outcomes (match challan_verification_tests.expectedResult). */
export const VERIFY = Object.freeze({
  GENUINE_PAID: 'GENUINE_PAID',
  INVALID_CODE: 'INVALID_CODE',
  UNPAID: 'UNPAID',
  REJECTED: 'REJECTED',
  NOT_FOUND: 'NOT_FOUND'
});

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Pure decision function (no DB) so it can be unit-tested against all 22 supplied cases.
 *
 * Order matters: the dataset's UNPAID and REJECTED cases carry an EMPTY code, so the challan's
 * status is evaluated before the code. A code is only meaningful for a paid challan.
 *
 * @param {{status:string, verificationCode?:string|null}|null} challan
 * @param {string} code  code typed by the verifier (case-insensitive, whitespace ignored)
 */
export function decideVerification(challan, code) {
  if (!challan) return VERIFY.NOT_FOUND;
  if (challan.status === 'rejected') return VERIFY.REJECTED;
  if (challan.status !== 'paid') return VERIFY.UNPAID;
  const typed = String(code ?? '').replace(/\s+/g, '').toUpperCase();
  if (!typed || !challan.verificationCode || !safeEqual(typed, challan.verificationCode.toUpperCase())) return VERIFY.INVALID_CODE;
  return VERIFY.GENUINE_PAID;
}

/** Unambiguous alphabet (no 0/O/1/I), 8 chars → 32^8 ≈ 1.1e12 combinations, generated with a CSPRNG. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateVerificationCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length]; // 256 % 32 === 0 → no modulo bias
  return out;
}

export const VERIFY_MESSAGES = Object.freeze({
  GENUINE_PAID: 'Genuine challan. Payment has been received.',
  INVALID_CODE: 'The verification code does not match this challan. The document may be forged.',
  UNPAID: 'This challan is genuine but has not been paid.',
  REJECTED: 'This challan was rejected by the university accounts office.',
  NOT_FOUND: 'No challan with this number exists.'
});
