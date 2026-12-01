const path = require('node:path');
const express = require('express');
const authRouter = require('./routes/auth');
const batcaveRouter = require('./routes/batcave');

const PORT = 3000;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/auth', authRouter);
app.use('/', batcaveRouter);

app.listen(PORT, () => console.log(`Batcave sur http://localhost:${PORT}`));
