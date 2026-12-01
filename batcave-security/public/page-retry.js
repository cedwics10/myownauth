// La garde de 5 s évite une boucle si le jeton renouvelé était encore refusé.
const key = `auth-retry:${location.pathname}`;
const toLogin = () => location.replace('/login.html');

if (Date.now() - Number(sessionStorage.getItem(key) || 0) < 5000) {
  toLogin();
} else {
  sessionStorage.setItem(key, String(Date.now()));
  fetch('/api/auth/refresh', { method: 'POST' })
    .then((response) => (response.ok ? location.reload() : toLogin()))
    .catch(toLogin);
}
