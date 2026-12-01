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
    showMessage(data.message, 'success');
    form.reset();
  } catch {
    showMessage('Serveur injoignable.', 'error');
  }
});
