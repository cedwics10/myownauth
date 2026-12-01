const form = document.getElementById('login-form');
const message = document.getElementById('message');
const setupLink = document.getElementById('setup-link');
const totpForm = document.getElementById('totp-form');
const totpMessage = document.getElementById('totp-message');
const totpBack = document.getElementById('totp-back');

let pendingUsername = '';

function show(element, text, state) {
  element.textContent = text;
  element.dataset.state = state;
  element.hidden = false;
}

function showPasswordStep() {
  totpForm.hidden = true;
  form.hidden = false;
  form.password.value = '';
  form.password.focus();
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { response, data: await response.json().catch(() => ({})) };
}

// Premier verrou : le mot de passe.
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;
  setupLink.hidden = true;

  try {
    const { response, data } = await postJson('/api/auth/login', {
      username: form.username.value,
      password: form.password.value,
    });

    // 403 : mot de passe correct, mais la 2FA n'est pas encore activée sur ce compte.
    if (response.status === 403 && data.code === '2FA_SETUP_REQUIRED') {
      show(message, data.message, 'error');
      setupLink.href = `/setup-2fa.html?username=${encodeURIComponent(form.username.value)}`;
      setupLink.hidden = false;
      return;
    }
    if (!response.ok) {
      show(message, data.message || 'Connexion refusée.', 'error');
      return;
    }
    // Aucun jeton d'accès n'a été délivré : on bascule sur le champ du code TOTP.
    if (data.requires2FA) {
      pendingUsername = data.username;
      form.hidden = true;
      totpMessage.hidden = true;
      totpForm.hidden = false;
      totpForm.code.value = '';
      totpForm.code.focus();
    }
  } catch {
    show(message, 'Serveur injoignable.', 'error');
  }
});

// Second verrou : le code TOTP. Le cookie mfaChallenge, posé par /login, est joint automatiquement.
totpForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const { response, data } = await postJson('/api/verify-2fa', {
      username: pendingUsername,
      code: totpForm.code.value.trim(),
    });
    if (response.ok) {
      window.location.href = '/dashboard.html';
      return;
    }
    // Jeton de défi expiré (plus de 5 min) ou blocage anti force brute : retour au mot de passe.
    if (data.code === 'CHALLENGE_EXPIRED' || response.status === 429) {
      showPasswordStep();
      show(message, data.message, 'error');
      return;
    }
    show(totpMessage, data.message || 'Code refusé.', 'error');
    totpForm.code.select();
  } catch {
    show(totpMessage, 'Serveur injoignable.', 'error');
  }
});

totpBack.addEventListener('click', () => {
  message.hidden = true;
  showPasswordStep();
});
