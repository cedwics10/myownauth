require('dotenv').config({ quiet: true });
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { attachUser } = require('./middlewares/authCheck');
const authRouter = require('./routes/auth');
const apiRouter = require('./routes/api');
const twoFactorRouter = require('./routes/twoFactor');
const adminRouter = require('./routes/admin');
const pagesRouter = require('./routes/pages');

const { PORT = 3000, JWT_SECRET } = process.env;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET manquant : copiez .env.example en .env et renseignez une clé.');
}

const app = express();
// En premier : les en-têtes de sécurité s'appliquent à toutes les réponses, fichiers statiques et erreurs compris.
app.use(helmet());
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use(attachUser);

app.use('/api/auth', authRouter);
// Avant apiRouter : celui-ci applique checkJWT à tout /api, or l'enrôlement 2FA se fait sans JWT.
app.use('/api', twoFactorRouter);
app.use('/api', apiRouter);
app.use('/admin', adminRouter);
app.use('/', pagesRouter);

app.listen(PORT, () => console.log(`Batcave sur http://localhost:${PORT}`));
