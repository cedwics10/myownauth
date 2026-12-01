const { authenticator } = require('@otplib/preset-v11');

// Tolérance d'horloge : le code du créneau de 30 s précédent et celui du suivant sont aussi acceptés (C−1, C, C+1),
// pour ne pas bloquer un téléphone légèrement décalé. otplib n'en accorde aucune par défaut (window: 0).
authenticator.options = { window: 1 };

const ISSUER = 'Batcave';
const TOTP_CODE = /^\d{6}$/;

function isValidTotp(code, secret) {
  return typeof code === 'string' && TOTP_CODE.test(code) && Boolean(secret) && authenticator.check(code, secret);
}

module.exports = { ISSUER, authenticator, isValidTotp };
