const express = require('express');
const QRCode = require('qrcode');
const db = require('../config/db');
const { checkCredentials } = require('../services/credentials');
const { ISSUER, LOCK_MINUTES, authenticator, isValidTotp, verifyTotpForLogin } = require('../services/totp');
const { fingerprintOf } = require('../middlewares/fingerprint');
const { logEvent } = require('../audit');
const {
  MFA_COOKIE,
  clearMfaCookie,
  createRefreshToken,
  revokeOtherRefreshTokens,
  setAccessCookie,
  setRefreshCookie,
  signAccessToken,
  verifyMfaChallenge,
} = require('../services/tokens');

const router = express.Router();

// Étape 4 : enrôlement, premier temps. Le premier facteur (mot de passe) est vérifié ici plutôt qu'avec
// un JWT : une fois la 2FA obligatoire au login, un compte sans 2FA n'obtient plus aucun jeton et ne
// pourrait donc jamais l'activer.
router.post('/setup-2fa', async (req, res) => {
  const user = await checkCredentials(req.body);
  if (!user) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }
  // Sinon, quelqu'un qui connaît le mot de passe remplacerait le secret et désactiverait la 2FA en place.
  if (user.two_factor_enabled === 1) {
    return res.status(409).json({ message: 'La double authentification est déjà active sur ce compte.' });
  }

  // 1. Clé secrète unique (K), encodée en Base32 : la racine des futurs codes à 6 chiffres.
  const secret = authenticator.generateSecret();
  // 2. URI otpauth:// standard, lisible par toutes les applications d'authentification.
  const otpauthUrl = authenticator.keyuri(user.username, ISSUER, secret);
  // 3. Secret en attente : two_factor_enabled reste à 0 tant qu'un premier code n'a pas été confirmé.
  db.prepare('UPDATE users SET two_factor_secret = ?, two_factor_enabled = 0 WHERE id = ?').run(secret, user.id);
  // 4. QR code en image PNG encodée en Base64 (data URL), affichable directement dans une balise <img>.
  const qrCode = await QRCode.toDataURL(otpauthUrl);

  // 5. Le secret en clair sert de secours si l'utilisateur ne peut pas scanner le QR code.
  res.json({ qrCode, secret });
});

// Étape 5 : enrôlement, second temps. Le premier code généré par le téléphone prouve que le téléphone
// et le serveur partagent le même secret et la même heure : seulement alors, la 2FA devient active.
router.post('/confirm-2fa', (req, res) => {
  // 1. Code à 6 chiffres et nom d'utilisateur envoyés par le client.
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  // 2. Secret mis en attente à l'étape 4.
  const user = db
    .prepare('SELECT id, two_factor_secret, two_factor_enabled FROM users WHERE username = ?')
    .get(username);
  if (user?.two_factor_enabled === 1) {
    return res.status(409).json({ message: 'La double authentification est déjà active sur ce compte.' });
  }

  // 3. Le code reçu est confronté au secret et à l'heure du serveur (authenticator.check).
  // 4. Code invalide ou expiré (ou aucun secret en attente) : 401, l'activation est abandonnée.
  if (!user || !isValidTotp(code, user.two_factor_secret)) {
    return res.status(401).json({ message: 'Code invalide ou expiré : vérifiez l’heure de votre téléphone et réessayez.' });
  }

  // 5. Synchronisation prouvée : la 2FA est verrouillée sur ce compte.
  db.prepare('UPDATE users SET two_factor_enabled = 1 WHERE id = ?').run(user.id);
  // Les sessions ouvertes avec le mot de passe seul sont fermées : la prochaine connexion exigera le code.
  revokeOtherRefreshTokens(user.id, null);
  res.json({ message: 'Double authentification activée : un code sera désormais demandé à chaque connexion.' });
});

// Étape 7 : second verrou. Seule cette route délivre les jetons d'accès et de rafraîchissement au navigateur.
router.post('/verify-2fa', (req, res) => {
  // 2. Nom d'utilisateur et code TOTP saisis.
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  // Le jeton de défi déposé par /login prouve que le mot de passe vient d'être validé pour CE compte.
  // Sans lui, un nom d'utilisateur et un code suffiraient : la 2FA ne serait plus qu'un seul facteur.
  let challenge;
  try {
    challenge = verifyMfaChallenge(req.cookies[MFA_COOKIE]);
  } catch {
    return res.status(401).json({ code: 'CHALLENGE_EXPIRED', message: 'Session de connexion expirée : saisissez de nouveau votre mot de passe.' });
  }
  if (challenge.username !== username) {
    return res.status(401).json({ code: 'CHALLENGE_EXPIRED', message: 'Session de connexion expirée : saisissez de nouveau votre mot de passe.' });
  }

  // 3. Secret TOTP de l'utilisateur.
  const user = db
    .prepare('SELECT id, username, two_factor_secret, two_factor_enabled, token_version FROM users WHERE id = ?')
    .get(challenge.id);
  if (!user || user.two_factor_enabled !== 1) {
    return res.status(401).json({ code: 'CHALLENGE_EXPIRED', message: 'Session de connexion expirée : saisissez de nouveau votre mot de passe.' });
  }

  // 4. Vérification du code par rapport à l'heure actuelle (authenticator.check, tolérance C−1 à C+1).
  const result = verifyTotpForLogin(user, code);
  if (result === 'locked') {
    logEvent('FRAUD', user.username, fingerprintOf(req));
    clearMfaCookie(res);
    return res.status(429).json({ message: `Trop de codes incorrects : double authentification bloquée ${LOCK_MINUTES} minutes.` });
  }
  // 5. Code faux ou expiré : 401.
  if (result !== 'ok') {
    return res.status(401).json({ message: 'Code invalide ou expiré.' });
  }

  // 6. Authentification complète : jeton d'accès (15 min) et jeton de rafraîchissement dans les cookies sécurisés.
  const fingerprint = fingerprintOf(req);
  clearMfaCookie(res);
  setAccessCookie(res, signAccessToken(user));
  setRefreshCookie(res, createRefreshToken(user, fingerprint));
  logEvent('LOGIN', user.username, fingerprint);
  res.json({ message: 'Connexion réussie.', user: { id: user.id, username: user.username } });
});

module.exports = router;
