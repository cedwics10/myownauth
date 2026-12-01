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

// En base, on ne garde qu'une empreinte SHA-256 : une fuite de la table ne donne aucun jeton utilisable.
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// is2FAVerified vaut false au login : seule la route /api/auth/2fa/verify délivre un jeton à true.
function signAccessToken(user, is2FAVerified = false) {
  return jwt.sign({ id: user.id, username: user.username, is2FAVerified }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_SECONDS,
  });
}

function verifyAccessToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

const insertRefreshToken = db.prepare(`
  INSERT INTO refresh_tokens (token_hash, user_id, ip_address, user_agent, two_factor_verified, expires_at)
  VALUES (?, ?, ?, ?, ?, datetime('now', ?))
`);

function createRefreshToken(user, fingerprint, twoFactorVerified = false) {
  const token = crypto.randomBytes(64).toString('hex');
  insertRefreshToken.run(
    hashToken(token),
    user.id,
    fingerprint.ip,
    fingerprint.userAgent,
    twoFactorVerified ? 1 : 0,
    `+${REFRESH_TOKEN_DAYS} days`
  );
  return token;
}

const selectRefreshToken = db.prepare(`
  SELECT refresh_tokens.id, refresh_tokens.user_id, refresh_tokens.ip_address, refresh_tokens.user_agent,
         refresh_tokens.status, refresh_tokens.two_factor_verified,
         refresh_tokens.expires_at > datetime('now') AS valid, users.username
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

const markUsed = db.prepare("UPDATE refresh_tokens SET status = 'used' WHERE id = ? AND status = 'active'");

// Rotation : l'ancien jeton passe à « used » (il reste en base pour détecter un rejeu) et un nouveau
// est émis. La condition status = 'active' rend l'opération atomique : si deux requêtes présentent
// le même jeton en même temps, une seule obtient un successeur, l'autre est traitée comme un vol.
const rotateRefreshToken = db.transaction((row, fingerprint) => {
  if (markUsed.run(row.id).changes === 0) {
    return null;
  }
  return createRefreshToken({ id: row.user_id }, fingerprint, row.two_factor_verified === 1);
});

const markTwoFactorVerified = db.prepare('UPDATE refresh_tokens SET two_factor_verified = 1 WHERE id = ?');

// La validation 2FA est mémorisée sur le refreshToken : les jetons d'accès renouvelés ensuite la conservent.
function rememberTwoFactor(row) {
  markTwoFactorVerified.run(row.id);
}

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
  REFRESH_COOKIE,
  clearAuthCookies,
  createRefreshToken,
  findRefreshToken,
  hashToken,
  revokeOtherRefreshTokens,
  revokeRefreshToken,
  rememberTwoFactor,
  rotateRefreshToken,
  setAccessCookie,
  setRefreshCookie,
  signAccessToken,
  verifyAccessToken,
};
