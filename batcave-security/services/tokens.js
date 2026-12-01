const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

// TP4 : 15 minutes maximum. ACCESS_TOKEN_TTL (en secondes, dans .env) permet de raccourcir
// la durée pour une démonstration, jamais de dépasser ce plafond.
const MAX_ACCESS_TOKEN_SECONDS = 15 * 60;
const ACCESS_TOKEN_SECONDS = Math.min(Number(process.env.ACCESS_TOKEN_TTL) || MAX_ACCESS_TOKEN_SECONDS, MAX_ACCESS_TOKEN_SECONDS);
const REFRESH_TOKEN_DAYS = 7;

const ACCESS_COOKIE = 'token';
const REFRESH_COOKIE = 'refreshToken';
const MFA_COOKIE = 'mfaChallenge';
const MFA_CHALLENGE_SECONDS = 5 * 60;

// Deux sortes de JWT signés avec la même clé : l'audience les distingue. Sans elle, le jeton de défi
// MFA (mot de passe validé, code TOTP pas encore saisi) serait accepté comme jeton d'accès.
const ACCESS_AUDIENCE = 'batcave-api';
const MFA_AUDIENCE = 'batcave-mfa';

// httpOnly contre le XSS (illisible en JavaScript), secure contre le MITM (envoyé uniquement en HTTPS),
// sameSite strict contre le CSRF (jamais joint à une requête venue d'un autre site).
// Les navigateurs considèrent http://localhost comme sûr : secure n'empêche pas de tester en local.
const baseCookie = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
};
// Le refreshToken n'est envoyé qu'aux routes /api/auth (refresh, logout) : il ne voyage pas à chaque requête.
const accessCookie = { ...baseCookie, path: '/' };
const refreshCookie = { ...baseCookie, path: '/api/auth' };
const mfaCookie = { ...baseCookie, path: '/api/verify-2fa' };

// En base, on ne garde qu'une empreinte SHA-256 : une fuite de la table ne donne aucun jeton utilisable.
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// ver : la version des jetons de l'utilisateur au moment de la signature (voir revokeAllSessions).
function signAccessToken(user) {
  return jwt.sign({ id: user.id, username: user.username, ver: user.token_version }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_SECONDS,
    audience: ACCESS_AUDIENCE,
  });
}

function verifyAccessToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET, { audience: ACCESS_AUDIENCE });
}

// Preuve que le premier facteur (mot de passe) vient d'être validé : sans elle, /api/verify-2fa
// accepterait un nom d'utilisateur et un code TOTP seuls, et la 2FA redeviendrait un seul facteur.
function signMfaChallenge(user) {
  return jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, {
    expiresIn: MFA_CHALLENGE_SECONDS,
    audience: MFA_AUDIENCE,
  });
}

function verifyMfaChallenge(token) {
  return jwt.verify(token, process.env.JWT_SECRET, { audience: MFA_AUDIENCE });
}

function setMfaCookie(res, challenge) {
  res.cookie(MFA_COOKIE, challenge, { ...mfaCookie, maxAge: MFA_CHALLENGE_SECONDS * 1000 });
}

function clearMfaCookie(res) {
  res.clearCookie(MFA_COOKIE, mfaCookie);
}

const insertRefreshToken = db.prepare(`
  INSERT INTO refresh_tokens (token_hash, user_id, ip_address, user_agent, expires_at)
  VALUES (?, ?, ?, ?, datetime('now', ?))
`);

function createRefreshToken(user, fingerprint) {
  const token = crypto.randomBytes(64).toString('hex');
  insertRefreshToken.run(hashToken(token), user.id, fingerprint.ip, fingerprint.userAgent, `+${REFRESH_TOKEN_DAYS} days`);
  return token;
}

const selectRefreshToken = db.prepare(`
  SELECT refresh_tokens.id, refresh_tokens.user_id, refresh_tokens.ip_address, refresh_tokens.user_agent,
         refresh_tokens.status, refresh_tokens.expires_at > datetime('now') AS valid,
         users.username, users.two_factor_enabled, users.token_version
  FROM refresh_tokens JOIN users ON users.id = refresh_tokens.user_id
  WHERE refresh_tokens.token_hash = ?
`);
const deleteRefreshTokenById = db.prepare('DELETE FROM refresh_tokens WHERE id = ?');
const purgeExpired = db.prepare("DELETE FROM refresh_tokens WHERE expires_at <= datetime('now')");

purgeExpired.run();

// Renvoie la ligne en base (avec le nom d'utilisateur), ou null si le jeton est inconnu.
// Un jeton expiré est supprimé au passage et traité comme inconnu.
function findRefreshToken(token) {
  if (!token) return null;
  const row = selectRefreshToken.get(hashToken(token));
  if (row && !row.valid) {
    deleteRefreshTokenById.run(row.id);
    return null;
  }
  return row ?? null;
}

function revokeRefreshToken(row) {
  deleteRefreshTokenById.run(row.id);
}

const deleteOtherRefreshTokens = db.prepare('DELETE FROM refresh_tokens WHERE user_id = ? AND id IS NOT ?');

// keepRow : la ligne de l'appareil courant, conservée pour ne pas le déconnecter (null = tout révoquer).
function revokeOtherRefreshTokens(userId, keepRow) {
  return deleteOtherRefreshTokens.run(userId, keepRow?.id ?? null).changes;
}

const deleteActiveRefreshTokens = db.prepare("DELETE FROM refresh_tokens WHERE user_id = ? AND status = 'active'");
const bumpTokenVersion = db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?');

// Vol détecté : tous les refreshTokens actifs sont supprimés (plus aucun renouvellement possible), les « used »
// restent en base jusqu'à expiration pour repérer un nouveau rejeu, et la version des jetons est incrémentée :
// les JWT d'accès déjà émis, celui du pirate compris, deviennent invalides immédiatement au lieu de vivre 15 min.
const revokeAllSessions = db.transaction((userId) => {
  bumpTokenVersion.run(userId);
  return deleteActiveRefreshTokens.run(userId).changes;
});

const markUsed = db.prepare("UPDATE refresh_tokens SET status = 'used' WHERE id = ? AND status = 'active'");

// Rotation : l'ancien jeton passe à « used » (il reste en base pour détecter un rejeu) et un nouveau
// est émis. La condition status = 'active' rend l'opération atomique : si deux requêtes présentent
// le même jeton en même temps, une seule obtient un successeur, l'autre est traitée comme un vol.
const rotateRefreshToken = db.transaction((row, fingerprint) => {
  if (markUsed.run(row.id).changes === 0) {
    return null;
  }
  return createRefreshToken({ id: row.user_id }, fingerprint);
});

function setAccessCookie(res, accessToken) {
  res.cookie(ACCESS_COOKIE, accessToken, { ...accessCookie, maxAge: ACCESS_TOKEN_SECONDS * 1000 });
}

function setRefreshCookie(res, refreshToken) {
  res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshCookie, maxAge: REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000 });
}

// Mêmes attributs qu'à la création (path compris), sinon le navigateur ne cible pas le bon cookie.
function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, accessCookie);
  res.clearCookie(REFRESH_COOKIE, refreshCookie);
}

module.exports = {
  ACCESS_COOKIE,
  ACCESS_TOKEN_SECONDS,
  MFA_COOKIE,
  REFRESH_COOKIE,
  clearAuthCookies,
  clearMfaCookie,
  createRefreshToken,
  findRefreshToken,
  hashToken,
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
  verifyMfaChallenge,
};
