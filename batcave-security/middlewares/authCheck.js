const db = require('../config/db');
const { ACCESS_COOKIE, verifyAccessToken } = require('../services/tokens');

const selectRole = db.prepare('SELECT role FROM users WHERE id = ?');

// Le rôle est relu en base à chaque requête : il n'est pas dans le JWT, une rétrogradation
// prend donc effet immédiatement, sans attendre l'expiration du jeton.
function isAdmin(user) {
  return Boolean(user) && selectRole.get(user.id)?.role === 'admin';
}

// Deux transports possibles pour le même JWT : le cookie (navigateur) ou l'en-tête
// Authorization: Bearer (clients sans cookies, comme la Bat-armure). L'en-tête, explicite, l'emporte.
function readAccessToken(req) {
  const header = req.headers.authorization;
  if (header !== undefined) {
    const [scheme, token, extra] = header.trim().split(/\s+/);
    if (scheme?.toLowerCase() !== 'bearer' || !token || extra) {
      return { error: 'En-tête Authorization invalide : format attendu « Bearer <JWT> ».', viaHeader: true };
    }
    return { token, viaHeader: true };
  }
  return { token: req.cookies?.[ACCESS_COOKIE], viaHeader: false };
}

function authenticate(req) {
  const { token, error: headerError, viaHeader } = readAccessToken(req);
  if (headerError) {
    return { error: headerError, viaHeader };
  }
  if (!token) {
    return { error: 'Jeton d’accès absent.', viaHeader };
  }
  try {
    const { id, username, is2FAVerified, exp } = verifyAccessToken(token);
    return { user: { id, username, is2FAVerified: is2FAVerified === true }, expiresAt: exp * 1000 };
  } catch (err) {
    return {
      error: err.name === 'TokenExpiredError' ? 'Jeton d’accès expiré.' : 'Jeton d’accès invalide.',
      viaHeader,
    };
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
  const { user, expiresAt, error, viaHeader } = authenticate(req);
  if (user) {
    req.user = user;
    req.tokenExpiresAt = expiresAt;
    return next();
  }

  res.status(401);
  if (viaHeader) {
    res.set('WWW-Authenticate', 'Bearer realm="Batcave", error="invalid_token"');
  }
  if (req.originalUrl.startsWith('/api/')) {
    return res.json({ message: error });
  }
  res.send(PAGE_RETRY);
}

// Même Retry Pattern que dashboard.js, pour les pages rendues par le serveur : on tente /refresh puis
// on recharge la page. La garde de 5 s évite une boucle si le jeton renouvelé était encore refusé.
const PAGE_RETRY = `<!doctype html><meta charset="utf-8"><title>Renouvellement du jeton…</title>
<p>Renouvellement du jeton d’accès… <a href="/login.html">Se connecter</a></p>
<script>
  const key = 'auth-retry:' + location.pathname;
  const toLogin = () => location.replace('/login.html');
  if (Date.now() - Number(sessionStorage.getItem(key) || 0) < 5000) {
    toLogin();
  } else {
    sessionStorage.setItem(key, String(Date.now()));
    fetch('/api/auth/refresh', { method: 'POST' })
      .then((response) => (response.ok ? location.reload() : toLogin()))
      .catch(toLogin);
  }
</script>`;

// À placer après checkJWT. 403 et non 401 : le jeton est valide, c'est la preuve d'identité qui manque ;
// un 401 ferait lancer au front un /refresh inutile.
function require2FA(req, res, next) {
  if (req.user.is2FAVerified) {
    return next();
  }
  res.status(403).json({ code: '2FA_REQUIRED', message: 'Double validation requise : saisissez le code transmis par Alfred.' });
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

module.exports = { attachUser, checkJWT, isAdmin, require2FA, requireAdmin };
