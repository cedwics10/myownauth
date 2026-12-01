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

module.exports = { isAuthenticated };
