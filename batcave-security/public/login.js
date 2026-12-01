const form = document.getElementById('login-form');
const message = document.getElementById('message');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: form.username.value, password: form.password.value }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      message.textContent = data.message || 'Connexion refusée.';
      message.hidden = false;
      return;
    }
    window.location.href = '/dashboard.html';
  } catch {
    message.textContent = 'Serveur injoignable.';
    message.hidden = false;
  }
});
