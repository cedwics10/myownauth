// Une même machine peut apparaître en IPv4 (127.0.0.1), en IPv4 mappée (::ffff:127.0.0.1) ou en IPv6 (::1)
// selon la façon dont le navigateur joint localhost : sans normalisation, on déclencherait de fausses alertes.
function normalizeIp(ip = '') {
  const v4 = ip.replace(/^::ffff:/, '');
  return v4 === '::1' ? '127.0.0.1' : v4;
}

function fingerprintOf(req) {
  return { ip: normalizeIp(req.ip), userAgent: req.headers['user-agent'] ?? '' };
}

module.exports = { fingerprintOf };
