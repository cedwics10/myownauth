const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../config/db');
const { fingerprintOf } = require('../middlewares/fingerprint');
const { logEvent } = require('../audit');
const { checkJWT } = require('../middlewares/authCheck');
const { checkCredentials } = require('../services/credentials');
const { LOCK_MINUTES, verifyTotpForLogin } = require('../services/totp');
const {
  ACCESS_TOKEN_SECONDS,
  REFRESH_COOKIE,
  clearAuthCookies,
  createRefreshToken,
  findRefreshToken,
  revokeAllSessions,
  revokeOtherRefreshTokens,
  revokeRefreshToken,
  rotateRefreshToken,
  setAccessCookie,
  setMfaCookie,
  setRefreshCookie,
  signAccessToken,
  signMfaChallenge,
  verifyAccessToken,
} = require('../services/tokens');

const router = express.Router();

// Recommandation ANSSI : 12 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial.
const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/;

function missingPasswordRules(password) {
  return [
    [password.length >= 12, '12 caractères minimum'],
    [/[A-Z]/.test(password), 'une majuscule'],
    [/[a-z]/.test(password), 'une minuscule'],
    [/\d/.test(password), 'un chiffre'],
    [/[^A-Za-z\d]/.test(password), 'un caractère spécial'],
  ].filter(([ok]) => !ok).map(([, rule]) => rule);
}

router.post('/register', async (req, res) => {
  const { username: rawUsername, password } = req.body ?? {};
  const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  if (!username || typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'Nom d’utilisateur et mot de passe requis.' });
  }
  if (/\s/.test(username)) {
    return res.status(400).json({ message: 'Le nom d’utilisateur ne doit pas contenir d’espaces.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ message: 'Le mot de passe doit faire au moins 8 caractères.' });
  }

  const hash = await bcrypt.hash(password, 10);
  try {
    db.prepare('INSERT INTO users (username, password) VALUES (?, ?)').run(username, hash);
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ message: 'Ce nom d’utilisateur est déjà pris.' });
    }
    throw err;
  }
  res.status(201).json({ message: 'Justicier enregistré.' });
});

const TWO_FACTOR_REQUIRED = {
  code: '2FA_SETUP_REQUIRED',
  message: 'Double authentification obligatoire : activez-la avant de vous connecter.',
};

// Étape 6 : premier verrou. Le mot de passe seul ne délivre plus jamais de jeton d'accès.
router.post('/login', async (req, res) => {
  const user = await checkCredentials(req.body);
  if (!user) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }

  // 403 et non 401 : l'identité est prouvée, mais le niveau de sécurité du compte est insuffisant.
  // Aucun jeton, aucun cookie.
  if (user.two_factor_enabled !== 1) {
    return res.status(403).json(TWO_FACTOR_REQUIRED);
  }

  // Pas encore de JWT d'accès : seulement le jeton de défi, à présenter à /api/verify-2fa (étape 7).
  setMfaCookie(res, signMfaChallenge(user));
  res.json({ requires2FA: true, username: user.username, message: 'Saisissez le code à 6 chiffres de votre application d’authentification.' });
});

// Pour les clients sans gestion de cookies (la Bat-armure) : le JWT est renvoyé dans le corps,
// à transmettre ensuite dans l'en-tête Authorization: Bearer. Pas de refreshToken ici.
// Zéro-Confiance : cette porte d'entrée exige aussi le second facteur. Un client sans cookies ne peut pas
// suivre le parcours en deux temps : il envoie le code TOTP dans la même requête.
router.post('/token', async (req, res) => {
  const user = await checkCredentials(req.body);
  if (!user) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }
  if (user.two_factor_enabled !== 1) {
    return res.status(403).json(TWO_FACTOR_REQUIRED);
  }
  const totp = verifyTotpForLogin(user, typeof req.body?.code === 'string' ? req.body.code.trim() : '');
  if (totp === 'locked') {
    logEvent('FRAUD', user.username, fingerprintOf(req));
    return res.status(429).json({ message: `Trop de codes incorrects : double authentification bloquée ${LOCK_MINUTES} minutes.` });
  }
  if (totp !== 'ok') {
    return res.status(401).json({ message: 'Code de double authentification invalide ou expiré.' });
  }
  logEvent('LOGIN', user.username, fingerprintOf(req));
  res.json({ token_type: 'Bearer', access_token: signAccessToken(user), expires_in: ACCESS_TOKEN_SECONDS });
});

// Challenge 1 : un jeton déjà utilisé qui revient signifie que l'attaquant et la victime possèdent le même.
// On ne peut pas savoir lequel est le vrai propriétaire : tous les deux sont déconnectés et devront
// repasser par le mot de passe et la 2FA.
function handleReuse(req, res, row) {
  const revoked = revokeAllSessions(row.user_id);
  console.warn(
    `[ALERTE] Réutilisation d’un refreshToken déjà utilisé pour « ${row.username} » : vol probable, `
    + `${revoked} jeton(s) de rafraîchissement actif(s) révoqué(s), jetons d’accès invalidés.`
  );
  logEvent('FRAUD', row.username, fingerprintOf(req));
  clearAuthCookies(res);
  res.status(401).json({ message: 'Réutilisation détectée : tous vos appareils ont été déconnectés.' });
}

router.post('/refresh', (req, res) => {
  const row = findRefreshToken(req.cookies[REFRESH_COOKIE]);
  if (!row) {
    clearAuthCookies(res);
    return res.status(401).json({ message: 'Jeton de rafraîchissement absent, expiré ou révoqué.' });
  }
  if (row.status === 'used') {
    return handleReuse(req, res, row);
  }
  // Session ouverte avant l'obligation de 2FA : elle n'est pas prolongée.
  if (row.two_factor_enabled !== 1) {
    revokeRefreshToken(row);
    clearAuthCookies(res);
    return res.status(401).json({ message: 'Double authentification obligatoire : reconnectez-vous.' });
  }

  // Un refreshToken volé puis rejoué depuis un autre appareil ou une autre adresse IP est révoqué.
  const current = fingerprintOf(req);
  if (row.ip_address !== current.ip || row.user_agent !== current.userAgent) {
    console.warn(
      `[ALERTE] Empreinte suspecte pour « ${row.username} » : refreshToken révoqué.\n`
      + `  attendu : ${row.ip_address} | ${row.user_agent}\n`
      + `  reçu    : ${current.ip} | ${current.userAgent}`
    );
    logEvent('FRAUD', row.username, current);
    revokeRefreshToken(row);
    clearAuthCookies(res);
    return res.status(401).json({ message: 'Empreinte suspecte : jeton de rafraîchissement révoqué.' });
  }

  const nextRefreshToken = rotateRefreshToken(row, current);
  if (!nextRefreshToken) {
    return handleReuse(req, res, row);
  }

  const accessToken = signAccessToken({ id: row.user_id, username: row.username, token_version: row.token_version });
  setAccessCookie(res, accessToken);
  setRefreshCookie(res, nextRefreshToken);
  res.json({ message: 'Jetons renouvelés.', tokenExpiresAt: verifyAccessToken(accessToken).exp * 1000 });
});

router.post('/change-password', checkJWT, async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
    return res.status(400).json({ message: 'Ancien et nouveau mots de passe requis.' });
  }

  const user = db.prepare('SELECT id, password FROM users WHERE id = ?').get(req.user.id);
  // 403 et non 401 : le front interpréterait un 401 comme un jeton expiré et lancerait un /refresh.
  if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
    return res.status(403).json({ message: 'Ancien mot de passe incorrect.' });
  }

  if (!STRONG_PASSWORD.test(newPassword)) {
    return res.status(400).json({
      message: `Mot de passe trop faible. Il manque : ${missingPasswordRules(newPassword).join(', ')}.`,
    });
  }
  if (await bcrypt.compare(newPassword, user.password)) {
    return res.status(400).json({ message: 'Le nouveau mot de passe doit être différent de l’ancien.' });
  }

  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await bcrypt.hash(newPassword, 10), user.id);
  const revoked = revokeOtherRefreshTokens(user.id, findRefreshToken(req.cookies[REFRESH_COOKIE]));
  res.json({ message: `Mot de passe modifié. Autres appareils déconnectés : ${revoked}.` });
});

router.post('/logout', (req, res) => {
  const row = findRefreshToken(req.cookies[REFRESH_COOKIE]);
  const username = row?.username ?? req.user?.username;
  if (username) {
    logEvent('LOGOUT', username, fingerprintOf(req));
  }
  // Le DELETE passe avant l'effacement des cookies : même si le client garde une copie
  // du refreshToken (téléphone volé), elle ne vaut plus rien côté serveur.
  if (row) {
    revokeRefreshToken(row);
  }
  clearAuthCookies(res);
  res.json({ message: 'Déconnexion réussie.' });
});

module.exports = router;
