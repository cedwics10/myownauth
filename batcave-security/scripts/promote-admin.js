// Usage : npm run promote-admin -- <nom_utilisateur>
const db = require('../db');

const username = process.argv[2];
if (!username) {
  console.error('Usage : npm run promote-admin -- <nom_utilisateur>');
  process.exit(1);
}

const { changes } = db.prepare("UPDATE users SET role = 'admin' WHERE username = ?").run(username);
if (changes === 0) {
  console.error(`Aucun utilisateur « ${username} ».`);
  process.exit(1);
}
console.log(`« ${username} » est maintenant administrateur.`);
