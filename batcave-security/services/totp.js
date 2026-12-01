const { authenticator } = require('@otplib/preset-v11');
const db = require('../config/db');

// Tolérance d'horloge : le code du créneau de 30 s précédent et celui du suivant sont aussi acceptés (C−1, C, C+1),
// pour ne pas bloquer un téléphone légèrement décalé. otplib n'en accorde aucune par défaut (window: 0).
authenticator.options = { window: 1 };

const ISSUER = 'Batcave';
const TOTP_CODE = /^\d{6}$/;

// Anti force brute : un code n'a qu'un million de valeurs, dont 3 acceptées à tout instant (tolérance).
// Les échecs sont comptés en base, pas en mémoire : un redémarrage du serveur ne remet pas le compteur à zéro.
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const countFailures = db.prepare(`
  SELECT COUNT(*) AS total FROM mfa_failures WHERE user_id = ? AND failed_at > datetime('now', ?)
`);
const insertFailure = db.prepare('INSERT INTO mfa_failures (user_id) VALUES (?)');
const clearFailures = db.prepare('DELETE FROM mfa_failures WHERE user_id = ?');

function isValidTotp(code, secret) {
  return typeof code === 'string' && TOTP_CODE.test(code) && Boolean(secret) && authenticator.check(code, secret);
}

function isLocked(userId) {
  return countFailures.get(userId, `-${LOCK_MINUTES} minutes`).total >= MAX_FAILURES;
}

// Vérifie le code TOTP d'un compte dont la 2FA est active. Renvoie 'ok', 'invalid' ou 'locked'.
function verifyTotpForLogin(user, code) {
  if (isLocked(user.id)) {
    return 'locked';
  }
  if (isValidTotp(code, user.two_factor_secret)) {
    clearFailures.run(user.id);
    return 'ok';
  }
  insertFailure.run(user.id);
  return isLocked(user.id) ? 'locked' : 'invalid';
}

module.exports = { ISSUER, LOCK_MINUTES, authenticator, isValidTotp, verifyTotpForLogin };
