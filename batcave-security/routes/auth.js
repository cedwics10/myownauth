const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db');
const { render } = require('../views/render');
const { fingerprintOf } = require('../middlewares/fingerprint');

const router = express.Router();

// Hash comparé quand l'utilisateur n'existe pas : bcrypt tourne dans tous les cas,
// le temps de réponse ne révèle donc pas si le nom d'utilisateur existe.
const DUMMY_HASH = bcrypt.hashSync('batcave-dummy-password', 10);

function renderLogin({ error = '', username = '' } = {}) {
  return render('login', {
    error,
    username,
    errorHidden: error ? '' : 'hidden',
    status: 'SYSTÈME EN LIGNE',
    navTp2: 'is-active',
  });
}

router.get('/register', (req, res) => {
  res.send(render('register', { status: 'SYSTÈME EN LIGNE', navTp2: 'is-active' }));
});

router.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect('/bat-computer');
  }
  res.send(renderLogin());
});

router.post('/login', async (req, res, next) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const user = db.prepare('SELECT id, username, password FROM users WHERE username = ?').get(username);
  const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  if (!user || !passwordMatches) {
    return res.status(401).send(renderLogin({ error: 'Identifiants incorrects.', username }));
  }

  // Nouvel identifiant de session après le login : un ID fixé à l'avance par un pirate devient inutile.
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.user = { id: user.id, username: user.username };
    req.session.fingerprint = fingerprintOf(req);
    req.session.save((err) => {
      if (err) return next(err);
      res.redirect('/bat-computer');
    });
  });
});

router.get('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    // Mêmes attributs qu'à la création, sinon le navigateur ne cible pas le bon cookie.
    res.clearCookie('bat_identity', { path: '/', httpOnly: true, sameSite: 'strict' });
    res.redirect('/auth/login');
  });
});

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

module.exports = router;
