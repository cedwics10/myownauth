const session = require('express-session');

const ONE_DAY = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL = 15 * 60 * 1000;

class SqliteSessionStore extends session.Store {
  constructor(db) {
    super();
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sess TEXT NOT NULL,
        expires INTEGER NOT NULL
      );
    `);

    this.statements = {
      get: db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expires > ?'),
      set: db.prepare(`
        INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires
      `),
      touch: db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?'),
      destroy: db.prepare('DELETE FROM sessions WHERE sid = ?'),
      purge: db.prepare('DELETE FROM sessions WHERE expires <= ?'),
    };

    this.purgeExpired();
    // unref() : ce minuteur ne doit pas empêcher Node de s'arrêter.
    setInterval(() => this.purgeExpired(), CLEANUP_INTERVAL).unref();
  }

  static expiresAt(sess) {
    return sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + ONE_DAY;
  }

  purgeExpired() {
    this.statements.purge.run(Date.now());
  }

  get(sid, callback) {
    try {
      const row = this.statements.get.get(sid, Date.now());
      callback(null, row ? JSON.parse(row.sess) : null);
    } catch (err) {
      callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      this.statements.set.run(sid, JSON.stringify(sess), SqliteSessionStore.expiresAt(sess));
      callback?.(null);
    } catch (err) {
      callback?.(err);
    }
  }

  // Appelé par express-session quand la session est lue sans être modifiée (resave: false).
  touch(sid, sess, callback) {
    try {
      this.statements.touch.run(SqliteSessionStore.expiresAt(sess), sid);
      callback?.(null);
    } catch (err) {
      callback?.(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.statements.destroy.run(sid);
      callback?.(null);
    } catch (err) {
      callback?.(err);
    }
  }
}

module.exports = SqliteSessionStore;
