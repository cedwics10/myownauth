const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../config/db');
const { fingerprintOf } = require('../middlewares/fingerprint');
const { logEvent } = require('../audit');
const { checkJWT } = require('../middlewares/authCheck');
const { CODE_MINUTES, checkCode, issueCode } = require('../services/twoFactor');
const {
  ACCESS_TOKEN_SECONDS,
  REFRESH_COOKIE,
  clearAuthCookies,
  createRefreshToken,
  findRefreshToken,
  revokeOtherRefreshTokens,
  revokeRefreshToken,
  rememberTwoFactor,
  rotateRefreshToken,
  setAccessCookie,
  setRefreshCookie,
  signAccessToken,
  verifyAccessToken,
} = require('../services/tokens');

const router = express.Router();

// Hash comparé quand l'utilisateur n'existe pas : bcrypt tourne dans tous les cas,
// le temps de réponse ne révèle donc pas si le nom d'utilisateur existe.
const DUMMY_HASH = bcrypt.hashSync('batcave-dummy-password', 10);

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

async function checkCredentials(body) {
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const user = db.prepare('SELECT id, username, password FROM users WHERE username = ?').get(username);
  const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  return user && passwordMatches ? user : null;
}

router.post('/login', async (req, res) => {
  const user = await checkCredentials(req.body);
  if (!user) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }

  const fingerprint = fingerprintOf(req);
  setAccessCookie(res, signAccessToken(user));
  setRefreshCookie(res, createRefreshToken(user, fingerprint));
  logEvent('LOGIN', user.username, fingerprint);
  res.json({ message: 'Connexion réussie.', user: { id: user.id, username: user.username } });
});

// Pour les clients sans gestion de cookies (la Bat-armure) : le JWT est renvoyé dans le corps,
// à transmettre ensuite dans l'en-tête Authorization: Bearer. Pas de refreshToken ici.
router.post('/token', async (req, res) => {
  const user = await checkCredentials(req.body);
  if (!user) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }
  logEvent('LOGIN', user.username, fingerprintOf(req));
  res.json({ token_type: 'Bearer', access_token: signAccessToken(user), expires_in: ACCESS_TOKEN_SECONDS });
});

// Un jeton déjà utilisé qui revient : l'attaquant et la victime possèdent le même. On ne peut pas
// savoir lequel est le vrai propriétaire, donc tous les appareils de l'utilisateur sont déconnectés.
function handleReuse(req, res, row) {
  const revoked = revokeOtherRefreshTokens(row.user_id, null);
  console.warn(
    `[ALERTE] Réutilisation d’un refreshToken déjà utilisé pour « ${row.username} » : `
    + `vol probable, ${revoked} jeton(s) révoqué(s), tous les appareils sont déconnectés.`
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

  const accessToken = signAccessToken({ id: row.user_id, username: row.username }, row.two_factor_verified === 1);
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

// Simulation du canal d'Alfred : le code est affiché dans la console du serveur, jamais renvoyé au navigateur.
router.post('/2fa/request', checkJWT, (req, res) => {
  const code = issueCode(req.user.id);
  console.log(`[ALFRED] Code de double validation pour « ${req.user.username} » : ${code} (valable ${CODE_MINUTES} min)`);
  res.json({ message: `Alfred vous a transmis un code à 6 chiffres, valable ${CODE_MINUTES} minutes.` });
});

// Les erreurs répondent 400 et non 401 : le front prendrait un 401 pour un jeton expiré.
router.post('/2fa/verify', checkJWT, (req, res) => {
  const result = checkCode(req.user.id, req.body?.code);
  if (result === 'missing') {
    return res.status(400).json({ message: 'Aucun code en attente : demandez d’abord un code à Alfred.' });
  }
  if (result === 'expired' || result === 'locked') {
    return res.status(400).json({
      message: result === 'expired' ? 'Code expiré : demandez-en un nouveau.' : 'Trop d’essais : demandez un nouveau code.',
    });
  }
  if (result !== 'ok') {
    return res.status(400).json({ message: `Code incorrect. Essais restants : ${result.invalid}.` });
  }

  const accessToken = signAccessToken(req.user, true);
  setAccessCookie(res, accessToken);
  const row = findRefreshToken(req.cookies[REFRESH_COOKIE]);
  if (row) {
    rememberTwoFactor(row);
  }
  res.json({ message: 'Identité confirmée.', tokenExpiresAt: verifyAccessToken(accessToken).exp * 1000 });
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
