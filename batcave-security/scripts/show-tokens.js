const db = require('../config/db');

const rows = db.prepare(`
  SELECT refresh_tokens.id, users.username, substr(refresh_tokens.token_hash, 1, 12) || '…' AS token_hash,
         refresh_tokens.status, refresh_tokens.ip_address, refresh_tokens.created_at, refresh_tokens.expires_at
  FROM refresh_tokens JOIN users ON users.id = refresh_tokens.user_id
  ORDER BY refresh_tokens.id
`).all();

if (rows.length === 0) {
  console.log('Table refresh_tokens vide : aucun jeton de rafraîchissement actif.');
} else {
  console.table(rows);
}
