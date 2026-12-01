require('dotenv').config({ quiet: true });
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const db = require('./db');
const SqliteSessionStore = require('./stores/SqliteSessionStore');
const { checkFingerprint } = require('./middlewares/fingerprint');
const authRouter = require('./routes/auth');
const batcaveRouter = require('./routes/batcave');
const adminRouter = require('./routes/admin');

const { PORT = 3000, SESSION_SECRET } = process.env;
if (!SESSION_SECRET) {
  throw new Error('SESSION_SECRET manquant : copiez .env.example en .env et renseignez une clé.');
}

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(
  session({
    name: 'bat_identity',
    secret: SESSION_SECRET,
    // Sessions écrites dans la table sessions de database.db : elles survivent à un redémarrage.
    store: new SqliteSessionStore(db),
    resave: false,
    // Pas de cookie tant que l'utilisateur ne s'est pas connecté.
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 1800000,
    },
  })
);

app.use(checkFingerprint);

app.use('/auth', authRouter);
app.use('/admin', adminRouter);
app.use('/', batcaveRouter);

app.listen(PORT, () => console.log(`Batcave sur http://localhost:${PORT}`));
