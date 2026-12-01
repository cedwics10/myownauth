const bcrypt = require('bcrypt');
const db = require('../db');

// Hash comparé quand l'utilisateur n'existe pas : bcrypt tourne dans tous les cas,
// le temps de réponse ne révèle donc pas si le nom d'utilisateur existe.
const DUMMY_HASH = bcrypt.hashSync('batcave-dummy-password', 10);

function denyAccess(res) {
  res.set('WWW-Authenticate', 'Basic realm="Batcave", charset="UTF-8"');
  res.status(401).json({ message: 'Accès refusé.' });
}

async function basicAuth(req, res, next) {
  const [scheme, encoded] = (req.headers.authorization ?? '').trim().split(/\s+/);
  if (scheme.toLowerCase() !== 'basic' || !encoded) {
    return denyAccess(res);
  }

  const credentials = Buffer.from(encoded, 'base64').toString('utf8');
  const separator = credentials.indexOf(':');
  if (separator === -1) {
    return denyAccess(res);
  }
  const username = credentials.slice(0, separator);
  const password = credentials.slice(separator + 1);

  const user = db.prepare('SELECT id, username, password FROM users WHERE username = ?').get(username);
  const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  if (!user || !passwordMatches) {
    return denyAccess(res);
  }
  req.user = { id: user.id, username: user.username };
  next();
}

module.exports = { basicAuth };
