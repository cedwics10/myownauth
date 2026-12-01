const crypto = require('node:crypto');
const db = require('../config/db');

const CODE_MINUTES = 5;
const MAX_ATTEMPTS = 5;

const hashCode = (code) => crypto.createHash('sha256').update(code).digest('hex');

const upsertCode = db.prepare(`
  INSERT INTO two_factor_codes (user_id, code_hash, attempts, expires_at)
  VALUES (?, ?, 0, datetime('now', ?))
  ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0, expires_at = excluded.expires_at
`);
const selectCode = db.prepare(`
  SELECT code_hash, attempts, expires_at > datetime('now') AS valid FROM two_factor_codes WHERE user_id = ?
`);
const countAttempt = db.prepare('UPDATE two_factor_codes SET attempts = attempts + 1 WHERE user_id = ?');
const deleteCode = db.prepare('DELETE FROM two_factor_codes WHERE user_id = ?');

// Un seul code en attente par utilisateur : en redemander un remplace le précédent.
function issueCode(userId) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  upsertCode.run(userId, hashCode(code), `+${CODE_MINUTES} minutes`);
  return code;
}

// Renvoie 'ok', 'missing', 'expired', 'locked' ou { invalid: essais restants }.
function checkCode(userId, code) {
  const row = selectCode.get(userId);
  if (!row) return 'missing';
  if (!row.valid) {
    deleteCode.run(userId);
    return 'expired';
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    deleteCode.run(userId);
    return 'locked';
  }

  const expected = Buffer.from(row.code_hash, 'hex');
  const received = Buffer.from(hashCode(String(code ?? '')), 'hex');
  if (crypto.timingSafeEqual(expected, received)) {
    deleteCode.run(userId);
    return 'ok';
  }
  countAttempt.run(userId);
  return { invalid: MAX_ATTEMPTS - row.attempts - 1 };
}

module.exports = { CODE_MINUTES, checkCode, issueCode };
