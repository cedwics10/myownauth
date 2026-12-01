const fs = require('node:fs');
const path = require('node:path');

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

// Les valeurs sont échappées : un nom d'utilisateur comme <script> ne peut pas injecter de code (XSS).
function render(view, values = {}) {
  return readView(view)
    .replace(/\{\{>\s*(\w+)\s*\}\}/g, (_, partial) => readView(`partials/${partial}`))
    .replace(/\{\{(\w+)\}\}/g, (_, key) => escapeHtml(values[key] ?? ''));
}

module.exports = { render };
