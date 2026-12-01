const fs = require('node:fs');
const path = require('node:path');
const { isAdmin } = require('../middlewares/authCheck');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function readView(name) {
  return fs.readFileSync(path.join(__dirname, `${name}.html`), 'utf8');
}

// {{valeur}} est échappée : un nom d'utilisateur comme <script> ne peut pas injecter de code (XSS).
// {{{valeur}}} est insérée telle quelle : réservé à du HTML déjà construit avec escapeHtml().
function render(view, values = {}) {
  return readView(view)
    .replace(/\{\{>\s*(\w+)\s*\}\}/g, (_, partial) => readView(`partials/${partial}`))
    .replace(/\{\{\{(\w+)\}\}\}/g, (_, key) => values[key] ?? '')
    .replace(/\{\{(\w+)\}\}/g, (_, key) => escapeHtml(values[key] ?? ''));
}

// Valeurs communes à toutes les pages (statut du menu, entrée Administration), surchargeables.
function renderPage(req, view, values = {}) {
  const user = req.session?.user;
  return render(view, {
    status: user ? 'SESSION ACTIVE' : 'SYSTÈME EN LIGNE',
    adminHidden: isAdmin(user) ? '' : 'hidden',
    ...values,
  });
}

module.exports = { escapeHtml, render, renderPage };
