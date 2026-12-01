const username = document.getElementById('username');
const tokenStatus = document.getElementById('token-status');
const arsenal = document.getElementById('arsenal');
const arsenalCount = document.getElementById('arsenal-count');
const reportForm = document.getElementById('report-form');
const message = document.getElementById('message');
const logoutButton = document.getElementById('logout');
const refreshProfileButton = document.getElementById('refresh-profile');
const passwordForm = document.getElementById('password-form');
const passwordMessage = document.getElementById('password-message');
const twofaStatus = document.getElementById('twofa-status');
const batmobileOpen = document.getElementById('batmobile-open');
const twofaForm = document.getElementById('twofa-form');
const twofaRequest = document.getElementById('twofa-request');
const batmobileMessage = document.getElementById('batmobile-message');
const batmobileCommands = document.getElementById('batmobile-commands');

let countdown;

function showMessage(text, state, target = message) {
  target.textContent = text;
  target.dataset.state = state;
  target.hidden = false;
}

let refreshInProgress = null;

// Si plusieurs requêtes reçoivent un 401 en même temps, elles attendent toutes le même /refresh
// au lieu d'en lancer un chacune.
function refreshAccessToken() {
  refreshInProgress ??= fetch('/api/auth/refresh', { method: 'POST' })
    .then(async (response) => {
      if (!response.ok) return false;
      const { tokenExpiresAt } = await response.json();
      showTokenCountdown(tokenExpiresAt);
      return true;
    })
    .catch(() => false)
    .finally(() => { refreshInProgress = null; });
  return refreshInProgress;
}

function redirectToLogin() {
  window.location.href = '/login.html';
  return new Promise(() => {});
}

// Retry Pattern : sur un 401, la requête est mise en pause, le jeton d'accès renouvelé en tâche de fond,
// puis la requête initiale rejouée une seule fois. Le navigateur joint lui-même les cookies.
async function apiFetch(url, options = {}) {
  const request = () => fetch(url, { ...options, headers: { 'Content-Type': 'application/json' } });

  let response = await request();
  if (response.status === 401) {
    console.info(`[auth] 401 sur ${url} : jeton d’accès expiré, rafraîchissement en arrière-plan…`);
    if (!(await refreshAccessToken())) {
      console.warn('[auth] rafraîchissement refusé (refreshToken expiré ou révoqué) : retour à la connexion.');
      return redirectToLogin();
    }
    console.info(`[auth] jeton d’accès renouvelé, rejeu de ${url}.`);
    response = await request();
    if (response.status === 401) {
      return redirectToLogin();
    }
  }
  return response;
}

async function api(url, options = {}) {
  const response = await apiFetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Erreur du serveur.');
    error.code = data.code;
    throw error;
  }
  return data;
}

// Le cookie est HttpOnly : le JavaScript ne peut pas le lire, l'heure d'expiration vient donc de /api/user/me.
function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} min ${String(seconds % 60).padStart(2, '0')} s` : `${seconds} s`;
}

function showTokenCountdown(expiresAt) {
  clearInterval(countdown);
  const tick = () => {
    const seconds = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
    tokenStatus.textContent = seconds > 0
      ? `Jeton d’accès valide encore ${formatDuration(seconds)}.`
      : 'Jeton d’accès expiré : il sera renouvelé automatiquement à la prochaine action.';
  };
  tick();
  countdown = setInterval(tick, 1000);
}

function renderArsenal(gadgets) {
  arsenal.replaceChildren();
  gadgets.forEach((gadget, index) => {
    const card = document.createElement('article');
    card.className = 'gadget-card';

    const number = document.createElement('span');
    number.className = 'gadget-index';
    number.textContent = `GADGET ${String(index + 1).padStart(2, '0')}`;

    const icon = document.createElement('span');
    icon.className = 'gadget-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '◆';

    const title = document.createElement('h3');
    title.textContent = gadget.name;

    const desc = document.createElement('p');
    desc.textContent = gadget.desc;

    card.append(number, icon, title, desc);
    arsenal.append(card);
  });
  arsenalCount.textContent = `${gadgets.length} élément${gadgets.length === 1 ? '' : 's'}`;
}

async function loadProfile() {
  const me = await api('/api/user/me');
  username.textContent = me.username;
  showTokenCountdown(me.tokenExpiresAt);
  twofaStatus.textContent = `is2FAVerified : ${me.is2FAVerified}`;
}

async function loadDashboard() {
  await loadProfile();
  renderArsenal(await api('/api/secrets'));
}

loadDashboard().catch((err) => { arsenalCount.textContent = err.message; });

refreshProfileButton.addEventListener('click', () => {
  loadProfile().catch((err) => showMessage(err.message, 'error'));
});

reportForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const report = await api('/api/reports', {
      method: 'POST',
      body: JSON.stringify({ content: reportForm.elements.content.value }),
    });
    showMessage(`Rapport n°${report.id} transmis.`, 'success');
    reportForm.reset();
  } catch (err) {
    showMessage(err.message, 'error');
  }
});

// Seule la confirmation est vérifiée ici, par confort : la robustesse du mot de passe
// est décidée par le serveur, qu'on ne peut pas contourner en modifiant ce script.
passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { currentPassword, newPassword, confirmPassword } = passwordForm.elements;
  if (newPassword.value !== confirmPassword.value) {
    showMessage('La confirmation ne correspond pas au nouveau mot de passe.', 'error', passwordMessage);
    return;
  }
  try {
    const { message: text } = await api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: currentPassword.value, newPassword: newPassword.value }),
    });
    showMessage(text, 'success', passwordMessage);
    passwordForm.reset();
  } catch (err) {
    showMessage(err.message, 'error', passwordMessage);
  }
});

function renderBatmobile({ commands }) {
  batmobileCommands.replaceChildren(...commands.map((command, index) => {
    const card = document.createElement('article');
    card.className = 'gadget-card';
    const number = document.createElement('span');
    number.className = 'gadget-index';
    number.textContent = `COMMANDE ${String(index + 1).padStart(2, '0')}`;
    const title = document.createElement('h3');
    title.textContent = command.name;
    const desc = document.createElement('p');
    desc.textContent = command.desc;
    card.append(number, title, desc);
    return card;
  }));
  batmobileCommands.hidden = false;
}

async function openBatmobile() {
  try {
    renderBatmobile(await api('/api/user/secret-batmobile'));
    twofaForm.hidden = true;
    showMessage('Accès autorisé : JWT final avec is2FAVerified = true.', 'success', batmobileMessage);
  } catch (err) {
    showMessage(err.message, 'error', batmobileMessage);
    twofaForm.hidden = err.code !== '2FA_REQUIRED';
  }
}

batmobileOpen.addEventListener('click', openBatmobile);

twofaRequest.addEventListener('click', async () => {
  try {
    const { message: text } = await api('/api/auth/2fa/request', { method: 'POST' });
    showMessage(`${text} Il s’affiche dans le terminal du serveur.`, 'success', batmobileMessage);
    twofaForm.elements.code.focus();
  } catch (err) {
    showMessage(err.message, 'error', batmobileMessage);
  }
});

twofaForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const { tokenExpiresAt } = await api('/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ code: twofaForm.elements.code.value.trim() }),
    });
    showTokenCountdown(tokenExpiresAt);
    twofaStatus.textContent = 'is2FAVerified : true';
    twofaForm.reset();
    await openBatmobile();
  } catch (err) {
    showMessage(err.message, 'error', batmobileMessage);
  }
});

logoutButton.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});
