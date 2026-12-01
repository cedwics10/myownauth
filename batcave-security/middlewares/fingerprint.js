const { renderPage } = require('../views/render');
const { logEvent } = require('../audit');

// Une même machine peut apparaître en IPv4 (127.0.0.1), en IPv4 mappée (::ffff:127.0.0.1) ou en IPv6 (::1)
// selon la façon dont le navigateur joint localhost : sans normalisation, on déclencherait de fausses alertes.
function normalizeIp(ip = '') {
  const v4 = ip.replace(/^::ffff:/, '');
  return v4 === '::1' ? '127.0.0.1' : v4;
}

function fingerprintOf(req) {
  return { ip: normalizeIp(req.ip), userAgent: req.headers['user-agent'] ?? '' };
}

function checkFingerprint(req, res, next) {
  const { user, fingerprint } = req.session;
  if (!user) {
    return next();
  }

  const current = fingerprintOf(req);
  if (fingerprint && fingerprint.ip === current.ip && fingerprint.userAgent === current.userAgent) {
    return next();
  }

  console.warn(
    `[ALERTE] Empreinte suspecte pour « ${user.username} » : session révoquée.\n`
    + `  attendu : ${fingerprint?.ip} | ${fingerprint?.userAgent}\n`
    + `  reçu    : ${current.ip} | ${current.userAgent}`
  );

  logEvent('FRAUD', user.username, current);

  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('bat_identity', { path: '/', httpOnly: true, sameSite: 'strict' });
    res.status(401);
    if (req.originalUrl.startsWith('/api/')) {
      return res.json({ message: 'Empreinte suspecte : session révoquée.' });
    }
    res.send(renderPage(req, 'alert', { status: 'ALERTE INTRUSION', navTp2: 'is-active' }));
  });
}

module.exports = { checkFingerprint, fingerprintOf };
