const db = require('../config/db');
const { ACCESS_COOKIE, verifyAccessToken } = require('../services/tokens');

const selectRole = db.prepare('SELECT role FROM users WHERE id = ?');

// Le rôle est relu en base à chaque requête : il n'est pas dans le JWT, une rétrogradation
// prend donc effet immédiatement, sans attendre l'expiration du jeton.
function isAdmin(user) {
  return Boolean(user) && selectRole.get(user.id)?.role === 'admin';
}

function authenticate(req) {
  const token = req.cookies?.[ACCESS_COOKIE];
  if (!token) {
    return { error: 'Jeton d’accès absent.' };
  }
  try {
    const { id, username, exp } = verifyAccessToken(token);
    return { user: { id, username }, expiresAt: exp * 1000 };
  } catch (err) {
    return { error: err.name === 'TokenExpiredError' ? 'Jeton d’accès expiré.' : 'Jeton d’accès invalide.' };
  }
}

// Ne bloque rien : sert seulement aux pages pour savoir qui est connecté (menu, accueil).
function attachUser(req, res, next) {
  const { user, expiresAt } = authenticate(req);
  req.user = user;
  req.tokenExpiresAt = expiresAt;
  next();
}

function checkJWT(req, res, next) {
  const { user, expiresAt, error } = authenticate(req);
  if (user) {
    req.user = user;
    req.tokenExpiresAt = expiresAt;
    return next();
  }

  res.status(401);
  if (req.originalUrl.startsWith('/api/')) {
    return res.json({ message: error });
  }
  // Un navigateur ne suit pas l'en-tête Location sur un 401 : la redirection passe par la page elle-même.
  res.send('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/login.html">'
    + '<p>Accès refusé. <a href="/login.html">Se connecter</a></p>');
}

// À placer après checkJWT.
function requireAdmin(req, res, next) {
  if (isAdmin(req.user)) {
    return next();
  }
  // Chargé ici pour éviter un require circulaire (render.js dépend de ce fichier).
  const { renderPage } = require('../views/render');
  res.status(403).send(renderPage(req, 'forbidden', { navAudit: 'is-active' }));
}

module.exports = { attachUser, checkJWT, isAdmin, requireAdmin };
