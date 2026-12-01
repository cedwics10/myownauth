const form = document.getElementById('login-form');
const message = document.getElementById('message');
const setupLink = document.getElementById('setup-link');

function showMessage(text, state) {
  message.textContent = text;
  message.dataset.state = state;
  message.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;
  setupLink.hidden = true;

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: form.username.value, password: form.password.value }),
    });
    const data = await response.json().catch(() => ({}));

    // 403 : mot de passe correct, mais la 2FA n'est pas encore activée sur ce compte.
    if (response.status === 403 && data.code === '2FA_SETUP_REQUIRED') {
      showMessage(data.message, 'error');
      setupLink.href = `/setup-2fa.html?username=${encodeURIComponent(form.username.value)}`;
      setupLink.hidden = false;
      return;
    }
    if (!response.ok) {
      showMessage(data.message || 'Connexion refusée.', 'error');
      return;
    }
    // Premier verrou franchi : aucun jeton d'accès n'a été délivré, le code TOTP est attendu.
    if (data.requires2FA) {
      showMessage(data.message, 'success');
      return;
    }
    window.location.href = '/dashboard.html';
  } catch {
    showMessage('Serveur injoignable.', 'error');
  }
});
