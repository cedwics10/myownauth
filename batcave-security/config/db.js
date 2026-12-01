const path = require('node:path');
const Database = require('better-sqlite3');

const db = new Database(path.join(__dirname, '..', 'database.db'));
// SQLite ne vérifie les clés étrangères que si on le lui demande.
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    two_factor_secret TEXT,
    two_factor_enabled INTEGER NOT NULL DEFAULT 0,
    token_version INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS connexions_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('LOGIN', 'LOGOUT', 'FRAUD')),
    ip_address TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS refresh_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ip_address TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used')),
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS mfa_failures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    failed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  DROP TABLE IF EXISTS sessions;
  DROP TABLE IF EXISTS two_factor_codes;
`);

// Bases créées avant le bonus 3 du TP2 : la table users n'a pas encore de colonne role.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
if (!userColumns.includes('role')) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))");
}

// Bases créées avant le TP4 : pas encore de colonnes pour la 2FA TOTP.
// two_factor_secret accepte NULL (aucune 2FA configurée) ; two_factor_enabled ne passe à 1
// qu'après confirmation d'un premier code, pour ne pas verrouiller le compte par erreur.
if (!userColumns.includes('two_factor_secret')) {
  db.exec('ALTER TABLE users ADD COLUMN two_factor_secret TEXT');
}
if (!userColumns.includes('two_factor_enabled')) {
  db.exec('ALTER TABLE users ADD COLUMN two_factor_enabled INTEGER NOT NULL DEFAULT 0');
}
// Challenge 1 du TP4 : version des jetons d'accès, incrémentée pour tous les révoquer d'un coup.
if (!userColumns.includes('token_version')) {
  db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
}

// Bases créées avant le challenge 1 du TP3 : pas encore de statut sur les refreshTokens.
const refreshColumns = db.prepare('PRAGMA table_info(refresh_tokens)').all().map((column) => column.name);
if (!refreshColumns.includes('status')) {
  db.exec("ALTER TABLE refresh_tokens ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used'))");
}
// Vestige de la 2FA simulée du TP3, remplacée par le TOTP du TP4.
if (refreshColumns.includes('two_factor_verified')) {
  db.exec('ALTER TABLE refresh_tokens DROP COLUMN two_factor_verified');
}

module.exports = db;
