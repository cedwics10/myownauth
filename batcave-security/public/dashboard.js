const username = document.getElementById('username');
const tokenStatus = document.getElementById('token-status');
const arsenal = document.getElementById('arsenal');
const arsenalCount = document.getElementById('arsenal-count');
const reportForm = document.getElementById('report-form');
const message = document.getElementById('message');
const logoutButton = document.getElementById('logout');

let countdown;

function showMessage(text, state) {
  message.textContent = text;
  message.dataset.state = state;
  message.hidden = false;
}

// Le navigateur joint lui-même le cookie token : aucun en-tête à construire.
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json' } });
  if (response.status === 401) {
    window.location.href = '/login.html';
    throw new Error('Jeton d’accès expiré.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Erreur du serveur.');
  return data;
}

// Le cookie est HttpOnly : le JavaScript ne peut pas le lire, l'heure d'expiration vient donc de /api/user/me.
function showTokenCountdown(expiresAt) {
  clearInterval(countdown);
  const tick = () => {
    const seconds = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
    tokenStatus.textContent = seconds > 0
      ? `Jeton d’accès valide encore ${seconds} s.`
      : 'Jeton d’accès expiré : la prochaine action sur la page le révélera.';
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

async function loadDashboard() {
  const me = await api('/api/user/me');
  username.textContent = me.username;
  showTokenCountdown(me.tokenExpiresAt);
  renderArsenal(await api('/api/secrets'));
}

loadDashboard().catch((err) => { arsenalCount.textContent = err.message; });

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

logoutButton.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});
