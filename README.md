# Batcave

## Architecture

- `app/` : API Express + SQLite (`app/database.db`, créée automatiquement) sur `http://localhost:3000`.
- `front/` : front Vue (Vite). Le proxy Vite redirige `/api/*` vers l'API.
- `batcave-security/` : **TP3**, authentification sans état par jetons JWT (voir [TP3](#tp3--le-système-de-jetons-de-la-batcave)). Serveur indépendant, avec ses propres pages.
- `schema-flux-jwt.png` : schéma du flux accessToken / refreshToken (étape 1 du TP3).

## Démarrer avec Docker (recommandé)

```powershell
docker compose up -d
```

Ouvrez `http://localhost:8088` pour le front et `http://localhost:8000` pour le TP3. Tout est défini dans `docker-compose.yml`, avec les Dockerfiles et la config nginx inline :

- `api` : Node 22 + Express, base SQLite dans le volume `batcave-data` (conservée entre les redémarrages) ;
- `front` : build Vite servi par nginx, qui relaie `/api/*` vers l'API ;
- `batcave-security` : serveur du TP3 sur le port 8000, base SQLite dans le volume `batcave-security-data`. Il lit `JWT_SECRET` dans `batcave-security/.env`, qui doit exister avant le build.

Commandes utiles :

```powershell
docker compose up -d --build                    # après une modification du code
docker compose up -d --build batcave-security   # reconstruire seulement le TP3
$env:BATCAVE_PORT=9000; docker compose up -d    # changer le port du front
$env:BATCAVE_SECURITY_PORT=9100; docker compose up -d  # changer le port du TP3
docker compose logs -f batcave-security         # logs du TP3 (alertes, codes d'Alfred)
docker compose down                             # arrêter (ajouter -v pour effacer les bases)
```

Une image Docker garde le code copié au moment du build : après chaque modification de `batcave-security/`, relancez `docker compose up -d --build batcave-security`.

## Démarrer sans Docker

```powershell
npm run setup   # une seule fois : installe app/ et front/
npm run dev     # lance l'API et le front ensemble
```

Ouvrez ensuite l'URL Vite affichée (par défaut `http://localhost:5173`).
`npm run api` et `npm run front` lancent chaque partie séparément, `npm test` exécute le smoke test de l'API.

## API

| Méthode | Route          | Description                                 |
| ------- | -------------- | ------------------------------------------- |
| GET     | `/api/secrets` | `{ gadgets: [{ name, description }] }`      |
| GET     | `/api/reports` | `{ reports: [{ id, content, createdAt }] }` |
| POST    | `/api/reports` | `{ content }` → `{ report }`                |

## Ajouter une page au menu

Tout se passe dans `front/src/menu.ts` :

1. Créez la vue, par exemple `front/src/views/Gotham.vue`.
2. Ajoutez (ou complétez) l'entrée dans la section voulue :

```ts
{
  path: '/gotham',
  label: 'Carte de Gotham',
  code: 'GM',
  hint: 'Surveillance de la ville.',
  component: () => import('./views/Gotham.vue'),
},
```

La route, le lien du menu latéral et le raccourci du tableau de bord sont générés automatiquement.
Une entrée sans `component` s'affiche « bientôt ». Les appels API passent par `api()` dans `front/src/api.ts`.

## TP3 : le système de jetons de la Batcave

Les sessions du TP2 sont remplacées par un modèle sans état côté serveur :

- **accessToken** : JWT signé avec `JWT_SECRET`, valable **15 secondes**, dans le cookie `token` (chemin `/`) ;
- **refreshToken** : chaîne aléatoire de 64 octets, valable **7 jours**, dans le cookie `refreshToken` (chemin `/api/auth` uniquement). En base, seule son empreinte SHA-256 est stockée.

Les deux cookies sont `HttpOnly` et `SameSite=Strict` (`Secure` en production). Le flux complet est décrit dans [`schema-flux-jwt.png`](schema-flux-jwt.png).

### Lancer

```powershell
cd batcave-security
copy .env.example .env   # puis renseigner JWT_SECRET (commande de génération dans le fichier)
npm install
npm start                # http://localhost:3000, redémarre à chaque modification
```

Avec Docker : `docker compose up -d --build batcave-security`, puis `http://localhost:8000`.

La page **Comment tester le TP3** (`/tests`) détaille, test par test, ce qu'il faut faire dans le navigateur, le terminal ou Postman, et ce qu'on doit observer. Sa section « Étape 6 » sert de déroulé pour la démonstration de validation.

### Scripts

```powershell
npm run show-tokens                       # affiche la table refresh_tokens (statut, IP, expiration)
npm run promote-admin -- <nom_utilisateur>  # donne accès au journal d'audit
```

Avec Docker : `docker compose exec batcave-security node scripts/show-tokens.js` (même principe pour `promote-admin.js`).

### Routes

| Méthode | Route                          | Accès                | Description                                                             |
| ------- | ------------------------------ | -------------------- | ----------------------------------------------------------------------- |
| GET     | `/`                            | public               | Accueil, avec l'état du jeton d'accès                                   |
| GET     | `/login.html`                  | public               | Connexion                                                               |
| GET     | `/register.html`               | public               | Inscription                                                             |
| GET     | `/dashboard.html`              | public (coquille)    | Tableau de bord : ses appels à `/api` sont protégés                     |
| GET     | `/tests`                       | public               | Guide de test du TP3                                                    |
| POST    | `/api/auth/register`           | public               | `{ username, password }` → 201, 400 ou 409                              |
| POST    | `/api/auth/login`              | public               | Dépose les cookies `token` et `refreshToken` (401 sinon)                |
| POST    | `/api/auth/token`              | public               | `{ token_type: "Bearer", access_token, expires_in }`, sans cookie       |
| POST    | `/api/auth/refresh`            | cookie refreshToken  | Rotation : nouveaux `token` et `refreshToken` (401 sinon)               |
| POST    | `/api/auth/logout`             | public               | `DELETE` du refreshToken en base, puis effacement des cookies           |
| POST    | `/api/auth/change-password`    | JWT                  | `{ currentPassword, newPassword }`, règles ANSSI                        |
| POST    | `/api/auth/2fa/request`        | JWT                  | Code à 6 chiffres affiché dans la console du serveur                    |
| POST    | `/api/auth/2fa/verify`         | JWT                  | `{ code }` → JWT avec `is2FAVerified: true`                             |
| GET     | `/api/user/me`                 | JWT                  | `{ id, username, is2FAVerified, tokenExpiresAt }`                       |
| GET     | `/api/user/secret-batmobile`   | JWT + 2FA            | Commandes critiques de la Batmobile (403 sans double validation)        |
| GET     | `/api/secrets`                 | JWT                  | `[{ name, desc, icon }]`                                                |
| POST    | `/api/reports`                 | JWT                  | `{ content }` → rapport lié à l'utilisateur                             |
| GET     | `/admin/audit`                 | JWT + admin          | Journal d'audit, filtrable avec `?action=LOGIN\|LOGOUT\|FRAUD`          |

« JWT » : cookie `token` **ou** en-tête `Authorization: Bearer <JWT>` (challenge 3).

### Codes de réponse

- **401** : jeton d'accès absent, expiré ou invalide. Le front y répond par un rafraîchissement automatique.
- **403** : jeton valide mais droit manquant (ancien mot de passe incorrect, double validation requise, rôle admin). Ce n'est jamais un 401, pour ne pas déclencher de rafraîchissement inutile.

### Organisation

```
server.js                     point d'entrée : middlewares et routeurs, aucune route
config/db.js                  SQLite : users, reports, connexions_audit, refresh_tokens, two_factor_codes
services/tokens.js            JWT, refreshTokens (création, rotation, révocation), cookies
services/twoFactor.js         codes de double validation (haché, 5 min, 5 essais, usage unique)
middlewares/authCheck.js      checkJWT (cookie ou Bearer), require2FA, requireAdmin
middlewares/fingerprint.js    empreinte IP + user-agent
routes/auth.js                /api/auth : register, login, token, refresh, logout, change-password, 2fa
routes/api.js                 /api : user/me, user/secret-batmobile, secrets, reports
routes/pages.js               pages HTML
routes/admin.js               /admin/audit
public/dashboard.js           Retry Pattern : sur un 401, /refresh en arrière-plan puis rejeu
views/                        pages HTML, menu partagé (partials/sidebar.html), render.js
scripts/                      show-tokens.js, promote-admin.js
```

### Étapes

1. **Modélisation** : `schema-flux-jwt.png` à la racine du dépôt.
2. **Refacto** : plus de sessions. `POST /api/auth/login` génère les deux jetons et les dépose dans deux cookies distincts. Le refreshToken est enregistré dans `refresh_tokens`.
3. **Rafraîchissement et révocation** : `POST /api/auth/refresh` vérifie le refreshToken en base et réémet un accessToken de 15 s. La déconnexion fait un `DELETE` de ce refreshToken avant d'effacer les cookies.
4. **Résilience du front** : `apiFetch()` dans `public/dashboard.js` met la requête en pause sur un 401, appelle `/refresh` (un seul appel partagé si plusieurs requêtes échouent en même temps), rejoue la requête, ou redirige vers `login.html` si le refresh échoue. Les pages rendues par le serveur (journal d'audit) appliquent le même principe au rechargement.
5. **Mot de passe** : `POST /api/auth/change-password` vérifie l'ancien mot de passe avec `bcrypt.compare()` et le nouveau avec une regex ANSSI (12 caractères, majuscule, minuscule, chiffre, caractère spécial), **côté serveur**. Les refreshTokens des autres appareils sont révoqués.
6. **Validation** : les deux cookies à la connexion, `token` qui s'efface après 15 s, le rafraîchissement transparent visible dans la console, puis la déconnexion qui efface les cookies et la ligne en base.

### Challenges

1. **Rotation et détection de vol** : chaque `/refresh` passe le jeton utilisé en `used` et en émet un nouveau. Si un jeton `used` est présenté à nouveau, tous les refreshTokens de l'utilisateur sont supprimés (tous ses appareils sont déconnectés) et l'événement est enregistré comme `FRAUD`. Limite : deux onglets qui se rafraîchissent exactement au même moment déclenchent cette protection.
2. **Double validation** : le premier JWT contient `is2FAVerified: false` et `/api/user/secret-batmobile` répond 403. Le code d'Alfred (console du serveur) permet d'obtenir un JWT avec `is2FAVerified: true`. La validation est mémorisée sur le refreshToken et survit aux rafraîchissements.
3. **Bat-armure** : `checkJWT()` accepte aussi `Authorization: Bearer <JWT>`. Exemple en PowerShell :

   ```powershell
   $jwt = (Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/token -ContentType 'application/json' -Body '{"username":"<nom>","password":"<mot de passe>"}').access_token
   Invoke-RestMethod -Uri http://localhost:3000/api/user/me -Headers @{ Authorization = "Bearer $jwt" }
   ```

### Repris du TP2

- **Empreinte de l'appareil** : l'IP et le user-agent sont enregistrés avec le refreshToken. Un refreshToken présenté depuis un autre appareil est révoqué (401, alerte en console, `FRAUD` dans le journal). Dans Docker, toutes les requêtes venues du PC ont l'IP de la passerelle : seul le user-agent fait la différence.
- **Journal d'audit** : `LOGIN`, `LOGOUT` et `FRAUD` dans `connexions_audit`, consultables par les administrateurs sur `/admin/audit`.
- Le store de sessions SQLite du TP2 a disparu avec les sessions.
