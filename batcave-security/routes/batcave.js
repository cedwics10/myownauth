const path = require('node:path');
const express = require('express');
const db = require('../db');
const { basicAuth } = require('../middlewares/authCheck');

const router = express.Router();

const gadgets = [
  { name: 'Batarang', desc: 'Arme de jet', icon: 'fa-star' },
  { name: 'Grappin', desc: 'Lance-câble pour atteindre les toits', icon: 'fa-anchor' },
  { name: 'Batmobile', desc: 'Véhicule blindé', icon: 'fa-car' },
  { name: 'Ceinture utilitaire', desc: 'Rangement de tous les gadgets', icon: 'fa-toolbox' },
  { name: 'Bombe fumigène', desc: 'Couverture pour disparaître', icon: 'fa-smog' },
];

router.get('/bat-computer', basicAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'private', 'bat-computer.html'));
});

router.get('/api/secrets', basicAuth, (req, res) => {
  res.json(gadgets);
});

router.get('/api/me', basicAuth, (req, res) => {
  res.json({ id: req.user.id, username: req.user.username });
});

router.post('/api/reports', basicAuth, (req, res) => {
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
