const setupForm = document.getElementById('setup-form');
const setupMessage = document.getElementById('setup-message');
const enrolment = document.getElementById('enrolment');
const qrCode = document.getElementById('qr-code');
const secret = document.getElementById('secret');
const confirmForm = document.getElementById('confirm-form');
const confirmMessage = document.getElementById('confirm-message');

let enrolledUsername = '';

function showConfirmMessage(text, state) {
  confirmMessage.textContent = text;
  confirmMessage.dataset.state = state;
  confirmMessage.hidden = false;
}

setupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setupMessage.hidden = true;

  try {
    const response = await fetch('/api/setup-2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: setupForm.username.value, password: setupForm.password.value }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setupMessage.textContent = data.message || 'Activation refusée.';
      setupMessage.hidden = false;
      return;
    }

    qrCode.src = data.qrCode;
    // Groupes de 4 caractères, plus faciles à recopier ; textContent empêche toute injection HTML.
    secret.textContent = data.secret.match(/.{1,4}/g).join(' ');
    enrolledUsername = setupForm.username.value;
    setupForm.password.value = '';
    confirmForm.hidden = false;
    confirmMessage.hidden = true;
    enrolment.hidden = false;
    confirmForm.code.focus();
  } catch {
    setupMessage.textContent = 'Serveur injoignable.';
    setupMessage.hidden = false;
  }
});

confirmForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const response = await fetch('/api/confirm-2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: enrolledUsername, code: confirmForm.code.value.trim() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showConfirmMessage(data.message || 'Activation refusée.', 'error');
      confirmForm.code.select();
      return;
    }
    confirmForm.hidden = true;
    showConfirmMessage(data.message, 'success');
  } catch {
    showConfirmMessage('Serveur injoignable.', 'error');
  }
});
