const db = require('../config/db');

// Le secret TOTP n'est jamais affiché : seule sa présence l'est.
const rows = db.prepare(`
  SELECT id, username, role,
         CASE WHEN two_factor_secret IS NULL THEN 'non' ELSE 'oui' END AS secret_enregistre,
         two_factor_enabled
  FROM users
  ORDER BY id
`).all();

if (rows.length === 0) {
  console.log('Aucun utilisateur.');
} else {
  console.table(rows);
}
