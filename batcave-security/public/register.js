const form = document.getElementById('register-form');
const message = document.getElementById('message');

function showMessage(text, state) {
  message.textContent = text;
  message.dataset.state = state;
  message.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const username = form.username.value;
  const password = form.password.value;

  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      showMessage(data.message || 'Inscription refusée.', 'error');
      return;
    }
    // Sans 2FA, la connexion est refusée : on enchaîne directement sur l'activation.
    const setupUrl = `/setup-2fa.html?username=${encodeURIComponent(username)}`;
    showMessage(`${data.message} Étape suivante : activer la double authentification…`, 'success');
    form.reset();
    setTimeout(() => { window.location.href = setupUrl; }, 1500);
  } catch {
    showMessage('Serveur injoignable.', 'error');
  }
});
