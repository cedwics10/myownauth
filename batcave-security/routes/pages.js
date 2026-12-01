const express = require('express');
const { renderPage } = require('../views/render');

const router = express.Router();

router.get('/', (req, res) => {
  const { user, tokenExpiresAt } = req;
  const secondsLeft = user ? Math.max(0, Math.round((tokenExpiresAt - Date.now()) / 1000)) : 0;
  res.send(renderPage(req, 'home', {
    navHome: 'is-active',
    cta: user ? 'Ouvrir le tableau de bord' : 'Se connecter',
    signal: user ? 'ON' : 'OFF',
    signalState: user ? 'on' : 'off',
    signalTitle: user ? `JETON ACTIF // ${user.username}` : 'AUCUN JETON D’ACCÈS',
    signalText: user
      ? `Jeton d’accès valide encore ${secondsLeft} s.`
      : 'Connectez-vous, ou votre jeton de 15 s a expiré.',
  }));
});

router.get('/login.html', (req, res) => {
  if (req.user) {
    return res.redirect('/dashboard.html');
  }
  res.send(renderPage(req, 'login', { navTp3: 'is-active' }));
});

router.get('/register.html', (req, res) => {
  res.send(renderPage(req, 'register', { navTp3: 'is-active' }));
});

// Pas de checkJWT ici : la page est une coquille, ce sont ses appels à /api qui sont protégés.
// Elle peut ainsi être rechargée après l'expiration du jeton d'accès.
router.get('/dashboard.html', (req, res) => {
  res.send(renderPage(req, 'dashboard', { navTp3: 'is-active' }));
});

router.get('/tests', (req, res) => {
  res.send(renderPage(req, 'tests', { navTests: 'is-active' }));
});

module.exports = router;
