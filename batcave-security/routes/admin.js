const express = require('express');
const db = require('../db');
const { isAuthenticated, requireAdmin } = require('../middlewares/authCheck');
const { escapeHtml, renderPage } = require('../views/render');

const router = express.Router();

const ACTIONS = ['LOGIN', 'LOGOUT', 'FRAUD'];
const LIMIT = 500;

const selectCounts = db.prepare('SELECT action, COUNT(*) AS total FROM connexions_audit GROUP BY action');
const selectAll = db.prepare(
  'SELECT username, action, ip_address, user_agent, timestamp FROM connexions_audit ORDER BY id DESC LIMIT ?'
);
const selectByAction = db.prepare(
  'SELECT username, action, ip_address, user_agent, timestamp FROM connexions_audit WHERE action = ? ORDER BY id DESC LIMIT ?'
);

// SQLite stocke CURRENT_TIMESTAMP en UTC, sans fuseau : on l'affiche à l'heure de Paris.
function formatTimestamp(value) {
  return new Date(`${value.replace(' ', 'T')}Z`).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
}

function rowHtml(event) {
  return `<tr data-action="${event.action}">
    <td>${escapeHtml(formatTimestamp(event.timestamp))}</td>
    <td>${escapeHtml(event.username)}</td>
    <td><span class="audit-badge" data-action="${event.action}">${event.action}</span></td>
    <td class="audit-mono">${escapeHtml(event.ip_address)}</td>
    <td class="audit-ua">${escapeHtml(event.user_agent)}</td>
  </tr>`;
}

router.use(isAuthenticated, requireAdmin);

router.get('/audit', (req, res) => {
  const filter = ACTIONS.includes(req.query.action) ? req.query.action : '';
  const events = filter ? selectByAction.all(filter, LIMIT) : selectAll.all(LIMIT);

  const counts = Object.fromEntries(ACTIONS.map((action) => [action, 0]));
  for (const { action, total } of selectCounts.all()) counts[action] = total;
  const filterClass = (action) => (filter === action ? 'is-active' : '');

  res.send(renderPage(req, 'audit', {
    navAudit: 'is-active',
    countLogin: counts.LOGIN,
    countLogout: counts.LOGOUT,
    countFraud: counts.FRAUD,
    filterAll: filter ? '' : 'is-active',
    filterLogin: filterClass('LOGIN'),
    filterLogout: filterClass('LOGOUT'),
    filterFraud: filterClass('FRAUD'),
    shown: `${events.length} événement${events.length === 1 ? '' : 's'}${filter ? ` ${filter}` : ''}`,
    emptyHidden: events.length ? 'hidden' : '',
    tableHidden: events.length ? '' : 'hidden',
    rows: events.map(rowHtml).join(''),
  }));
});

module.exports = router;
