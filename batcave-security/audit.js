const db = require('./config/db');

const insertEvent = db.prepare(
  'INSERT INTO connexions_audit (username, action, ip_address, user_agent) VALUES (?, ?, ?, ?)'
);

// action : LOGIN, LOGOUT ou FRAUD. fingerprint : { ip, userAgent } (voir middlewares/fingerprint.js).
function logEvent(action, username, fingerprint) {
  insertEvent.run(username, action, fingerprint.ip, fingerprint.userAgent);
}

module.exports = { logEvent };
