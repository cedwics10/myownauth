const bcrypt = require('bcrypt');
const db = require('../config/db');

// Hash comparé quand l'utilisateur n'existe pas : bcrypt tourne dans tous les cas,
// le temps de réponse ne révèle donc pas si le nom d'utilisateur existe.
const DUMMY_HASH = bcrypt.hashSync('batcave-dummy-password', 10);

const selectUser = db.prepare(`
  SELECT id, username, password, two_factor_secret, two_factor_enabled, token_version FROM users WHERE username = ?
`);

// Premier facteur (ce que je sais) : renvoie l'utilisateur si le mot de passe est bon, sinon null.
async function checkCredentials(body) {
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const user = selectUser.get(username);
  const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  return user && passwordMatches ? user : null;
}

module.exports = { checkCredentials };
