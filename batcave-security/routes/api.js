const express = require('express');
const db = require('../config/db');
const { checkJWT } = require('../middlewares/authCheck');

const router = express.Router();

const gadgets = [
  { name: 'Batarang', desc: 'Arme de jet', icon: 'fa-star' },
  { name: 'Grappin', desc: 'Lance-câble pour atteindre les toits', icon: 'fa-anchor' },
  { name: 'Batmobile', desc: 'Véhicule blindé', icon: 'fa-car' },
  { name: 'Ceinture utilitaire', desc: 'Rangement de tous les gadgets', icon: 'fa-toolbox' },
  { name: 'Bombe fumigène', desc: 'Couverture pour disparaître', icon: 'fa-smog' },
];

router.use(checkJWT);

router.get('/user/me', (req, res) => {
  const { two_factor_enabled: twoFactorEnabled } = db
    .prepare('SELECT two_factor_enabled FROM users WHERE id = ?')
    .get(req.user.id);
  res.json({ ...req.user, twoFactorEnabled: twoFactorEnabled === 1, tokenExpiresAt: req.tokenExpiresAt });
});

router.get('/user/secret-batmobile', (req, res) => {
  res.json({
    vehicle: 'Batmobile',
    commands: [
      { name: 'Mode furtif', desc: 'Moteurs électriques, signature thermique masquée.' },
      { name: 'Blindage d’assaut', desc: 'Déploiement des plaques composites en 0,4 s.' },
      { name: 'Pilote automatique', desc: 'Retour à la Batcave par l’itinéraire le plus discret.' },
      { name: 'Autodestruction', desc: 'Séquence de 30 s, annulable par Alfred uniquement.' },
    ],
  });
});

router.get('/secrets', (req, res) => {
  res.json(gadgets);
});

router.post('/reports', (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content) {
    return res.status(400).json({ message: 'Le rapport ne peut pas être vide.' });
  }
  if (content.length > 2000) {
    return res.status(400).json({ message: 'Le rapport ne doit pas dépasser 2000 caractères.' });
  }

  const { lastInsertRowid } = db
    .prepare('INSERT INTO reports (user_id, content) VALUES (?, ?)')
    .run(req.user.id, content);
  const report = db
    .prepare('SELECT id, user_id AS userId, content, created_at AS createdAt FROM reports WHERE id = ?')
    .get(lastInsertRowid);
  res.status(201).json(report);
});

module.exports = router;
