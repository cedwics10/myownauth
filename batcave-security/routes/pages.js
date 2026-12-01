const express = require('express');
const { renderPage } = require('../views/render');

const router = express.Router();

router.get('/', (req, res) => {
  const { user, tokenExpiresAt } = req;
  const minutesLeft = user ? Math.max(1, Math.ceil((tokenExpiresAt - Date.now()) / 60000)) : 0;
  res.send(renderPage(req, 'home', {
    navHome: 'is-active',
    cta: user ? 'Ouvrir le tableau de bord' : 'Se connecter',
    signal: user ? 'ON' : 'OFF',
    signalState: user ? 'on' : 'off',
    signalTitle: user ? `JETON ACTIF // ${user.username}` : 'AUCUN JETON D’ACCÈS',
    signalText: user
      ? `Jeton d’accès valide encore ${minutesLeft} min au plus.`
      : 'Connectez-vous, ou votre jeton d’accès a expiré.',
  }));
});

router.get('/login.html', (req, res) => {
  if (req.user) {
    return res.redirect('/dashboard.html');
  }
  res.send(renderPage(req, 'login', { navTp4: 'is-active' }));
});

router.get('/register.html', (req, res) => {
  res.send(renderPage(req, 'register', { navTp4: 'is-active' }));
});

// Pas de checkJWT ici : la page est une coquille, ce sont ses appels à /api qui sont protégés.
// Elle peut ainsi être rechargée après l'expiration du jeton d'accès.
router.get('/dashboard.html', (req, res) => {
  res.send(renderPage(req, 'dashboard', { navTp4: 'is-active' }));
});

router.get('/setup-2fa.html', (req, res) => {
  const fromQuery = typeof req.query.username === 'string' ? req.query.username : '';
  res.send(renderPage(req, 'setup-2fa', { navSetup2fa: 'is-active', username: req.user?.username ?? fromQuery }));
});

router.get('/tests', (req, res) => {
  res.send(renderPage(req, 'tests', { navTests: 'is-active' }));
});

module.exports = router;
