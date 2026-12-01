const express = require('express');
const QRCode = require('qrcode');
const { authenticator } = require('@otplib/preset-v11');
const db = require('../config/db');
const { checkCredentials } = require('../services/credentials');

const router = express.Router();

const ISSUER = 'Batcave';

// Étape 4 : enrôlement, premier temps. Le premier facteur (mot de passe) est vérifié ici plutôt qu'avec
// un JWT : une fois la 2FA obligatoire au login, un compte sans 2FA n'obtient plus aucun jeton et ne
// pourrait donc jamais l'activer.
router.post('/setup-2fa', async (req, res) => {
  const user = await checkCredentials(req.body);
  if (!user) {
    return res.status(401).json({ message: 'Identifiants incorrects.' });
  }
  // Sinon, quelqu'un qui connaît le mot de passe remplacerait le secret et désactiverait la 2FA en place.
  if (user.two_factor_enabled === 1) {
    return res.status(409).json({ message: 'La double authentification est déjà active sur ce compte.' });
  }

  // 1. Clé secrète unique (K), encodée en Base32 : la racine des futurs codes à 6 chiffres.
  const secret = authenticator.generateSecret();
  // 2. URI otpauth:// standard, lisible par toutes les applications d'authentification.
  const otpauthUrl = authenticator.keyuri(user.username, ISSUER, secret);
  // 3. Secret en attente : two_factor_enabled reste à 0 tant qu'un premier code n'a pas été confirmé.
  db.prepare('UPDATE users SET two_factor_secret = ?, two_factor_enabled = 0 WHERE id = ?').run(secret, user.id);
  // 4. QR code en image PNG encodée en Base64 (data URL), affichable directement dans une balise <img>.
  const qrCode = await QRCode.toDataURL(otpauthUrl);

  // 5. Le secret en clair sert de secours si l'utilisateur ne peut pas scanner le QR code.
  res.json({ qrCode, secret });
});

module.exports = router;
