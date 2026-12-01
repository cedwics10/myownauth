const express = require('express');
const db = require('../db');
const { isAuthenticated } = require('../middlewares/authCheck');
const { render } = require('../views/render');

const router = express.Router();

const gadgets = [
  { name: 'Batarang', desc: 'Arme de jet', icon: 'fa-star' },
  { name: 'Grappin', desc: 'Lance-câble pour atteindre les toits', icon: 'fa-anchor' },
  { name: 'Batmobile', desc: 'Véhicule blindé', icon: 'fa-car' },
  { name: 'Ceinture utilitaire', desc: 'Rangement de tous les gadgets', icon: 'fa-toolbox' },
  { name: 'Bombe fumigène', desc: 'Couverture pour disparaître', icon: 'fa-smog' },
];

router.get('/', (req, res) => {
  const user = req.session.user;
  res.send(render('home', {
    navHome: 'is-active',
    status: user ? 'SESSION ACTIVE' : 'SYSTÈME EN LIGNE',
    cta: user ? 'Ouvrir le Bat-Computer' : 'Se connecter',
    signal: user ? 'ON' : 'OFF',
    signalState: user ? 'on' : 'off',
    signalTitle: user ? `BADGE ACTIF // ${user.username}` : 'AUCUN BADGE',
    signalText: user ? 'Session reconnue par le serveur.' : 'Connectez-vous pour recevoir votre badge.',
  }));
});

router.get('/bat-computer', isAuthenticated, (req, res) => {
  res.send(render('bat-computer', {
    username: req.session.user.username,
    status: 'SESSION ACTIVE',
    navTp2: 'is-active',
  }));
});

router.get('/tests', (req, res) => {
  res.send(render('tests', {
    status: req.session.user ? 'SESSION ACTIVE' : 'SYSTÈME EN LIGNE',
    navTests: 'is-active',
  }));
});

router.get('/api/secrets', isAuthenticated, (req, res) => {
  res.json(gadgets);
});

router.get('/api/me', isAuthenticated, (req, res) => {
  res.json(req.session.user);
});

router.post('/api/reports', isAuthenticated, (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content) {
    return res.status(400).json({ message: 'Le rapport ne peut pas être vide.' });
  }
  if (content.length > 2000) {
    return res.status(400).json({ message: 'Le rapport ne doit pas dépasser 2000 caractères.' });
  }

  const { lastInsertRowid } = db
    .prepare('INSERT INTO reports (user_id, content) VALUES (?, ?)')
    .run(req.session.user.id, content);
  const report = db
    .prepare('SELECT id, user_id AS userId, content, created_at AS createdAt FROM reports WHERE id = ?')
    .get(lastInsertRowid);
  res.status(201).json(report);
});

module.exports = router;
