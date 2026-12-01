const setupForm = document.getElementById('setup-form');
const setupMessage = document.getElementById('setup-message');
const enrolment = document.getElementById('enrolment');
const qrCode = document.getElementById('qr-code');
const secret = document.getElementById('secret');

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
    setupForm.password.value = '';
    enrolment.hidden = false;
  } catch {
    setupMessage.textContent = 'Serveur injoignable.';
    setupMessage.hidden = false;
  }
});
