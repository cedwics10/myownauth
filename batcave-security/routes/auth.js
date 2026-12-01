const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../config/db');
const { fingerprintOf } = require('../middlewares/fingerprint');
const { logEvent } = require('../audit');
const {
  clearAuthCookies,
  createRefreshToken,
  setAccessCookie,
  setRefreshCookie,
  signAccessToken,
} = require('../services/tokens');

const router = express.Router();

// Hash comparé quand l'utilisateur n'existe pas : bcrypt tourne dans tous les cas,
// le temps de réponse ne révèle donc pas si le nom d'utilisateur existe.
const DUMMY_HASH = bcrypt.hashSync('batcave-dummy-password', 10);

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

router.post('/login', async (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const user = db.prepare('SELECT id, username, password FROM users WHERE username = ?').get(username);
  const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  if (!user || !passwordMatches) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }

  const fingerprint = fingerprintOf(req);
  setAccessCookie(res, signAccessToken(user));
  setRefreshCookie(res, createRefreshToken(user, fingerprint));
  logEvent('LOGIN', user.username, fingerprint);
  res.json({ message: 'Connexion réussie.', user: { id: user.id, username: user.username } });
});

router.post('/logout', (req, res) => {
  if (req.user) {
    logEvent('LOGOUT', req.user.username, fingerprintOf(req));
  }
  clearAuthCookies(res);
  res.json({ message: 'Déconnexion réussie.' });
});

module.exports = router;
