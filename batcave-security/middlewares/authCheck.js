const db = require('../db');

const selectRole = db.prepare('SELECT role FROM users WHERE id = ?');

// Le rôle est relu en base à chaque requête : une rétrogradation prend effet immédiatement,
// sans attendre que l'administrateur se reconnecte.
function isAdmin(user) {
  return Boolean(user) && selectRole.get(user.id)?.role === 'admin';
}

function isAuthenticated(req, res, next) {
  if (req.session.user) {
    return next();
  }

  res.status(401);
  if (req.originalUrl.startsWith('/api/')) {
    return res.json({ message: 'Session absente ou expirée.' });
  }
  // Un navigateur ne suit pas l'en-tête Location sur un 401 : la redirection passe par la page elle-même.
  res.send('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/auth/login">'
    + '<p>Accès refusé. <a href="/auth/login">Se connecter</a></p>');
}

// À placer après isAuthenticated.
function requireAdmin(req, res, next) {
  if (isAdmin(req.session.user)) {
    return next();
  }
  // Chargé ici pour éviter un require circulaire (render.js dépend de ce fichier).
  const { renderPage } = require('../views/render');
  res.status(403).send(renderPage(req, 'forbidden', { navAudit: 'is-active' }));
}

module.exports = { isAdmin, isAuthenticated, requireAdmin };
