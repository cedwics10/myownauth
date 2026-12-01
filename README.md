# Batcave

## Architecture

- `app/` : API Express + SQLite (`app/database.db`, créée automatiquement) sur `http://localhost:3000`.
- `front/` : front Vue (Vite). Le proxy Vite redirige `/api/*` vers l'API.
- `batcave-security/` : **TP2**, authentification par session (voir [TP2](#tp2--le-système-de-badges-de-la-batcave)). Serveur indépendant, avec ses propres pages.

## Démarrer avec Docker (recommandé)

```powershell
docker compose up -d
```

Ouvrez `http://localhost:8088` pour le front et `http://localhost:8000` pour le TP2. Tout est défini dans `docker-compose.yml`, avec les Dockerfiles et la config nginx inline :

- `api` : Node 22 + Express, base SQLite dans le volume `batcave-data` (conservée entre les redémarrages) ;
- `front` : build Vite servi par nginx, qui relaie `/api/*` vers l'API ;
- `batcave-security` : serveur du TP2 sur le port 8000, base SQLite dans le volume `batcave-security-data`. Il lit `SESSION_SECRET` dans `batcave-security/.env`, qui doit exister avant le build.

Commandes utiles :

```powershell
docker compose up -d --build                    # après une modification du code
$env:BATCAVE_PORT=9000; docker compose up -d    # changer le port du front
$env:BATCAVE_SECURITY_PORT=9100; docker compose up -d  # changer le port du TP2
docker compose logs -f                          # suivre les logs
docker compose down                             # arrêter (ajouter -v pour effacer les bases)
```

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

## TP2 : le système de badges de la Batcave

Le Basic Auth du TP1 est remplacé par une session `express-session` : le justicier se connecte une fois et reçoit un cookie `bat_identity` (signé, `HttpOnly`, `SameSite=Strict`, 30 minutes).

### Lancer

```powershell
cd batcave-security
copy .env.example .env   # puis renseigner SESSION_SECRET (commande de génération dans le fichier)
npm install
npm start                # http://localhost:3000, redémarre à chaque modification
```

Avec Docker : `docker compose up -d --build batcave-security`, puis `http://localhost:8000`.

La page **Comment tester le TP2** (`/tests`) détaille, test par test, ce qu'il faut faire dans le navigateur et ce qu'on doit observer dans les DevTools.

### Nommer un administrateur (bonus 3)

```powershell
npm run promote-admin -- <nom_utilisateur>                                         # sans Docker
docker compose exec batcave-security node scripts/promote-admin.js <nom_utilisateur>  # avec Docker
```

### Routes

| Méthode | Route            | Accès       | Description                                                         |
| ------- | ---------------- | ----------- | ------------------------------------------------------------------- |
| GET     | `/`              | public      | Accueil, avec l'état de la session                                  |
| GET     | `/tests`         | public      | Guide de test du TP2                                                |
| GET     | `/auth/register` | public      | Formulaire d'inscription                                            |
| POST    | `/auth/register` | public      | `{ username, password }` → 201, 400 ou 409                          |
| GET     | `/auth/login`    | public      | Formulaire de connexion                                             |
| POST    | `/auth/login`    | public      | Formulaire → session régénérée, 302 vers `/bat-computer` (401 sinon) |
| GET     | `/auth/logout`   | public      | Détruit la session et le cookie, 302 vers `/auth/login`             |
| GET     | `/bat-computer`  | connecté    | Bat-Ordinateur : « Bienvenue, Justicier … », arsenal, rapports      |
| GET     | `/api/me`        | connecté    | `{ id, username }`                                                  |
| GET     | `/api/secrets`   | connecté    | `[{ name, desc, icon }]`                                            |
| POST    | `/api/reports`   | connecté    | `{ content }` → rapport lié à l'utilisateur                         |
| GET     | `/admin/audit`   | admin       | Journal d'audit, filtrable avec `?action=LOGIN\|LOGOUT\|FRAUD`      |

### Organisation

```
server.js                    point d'entrée : middlewares et routeurs, aucune route
db.js                        SQLite : users (avec role), reports, connexions_audit
audit.js                     écriture dans connexions_audit
routes/                      auth.js (/auth), batcave.js (pages et /api), admin.js (/admin)
middlewares/authCheck.js     isAuthenticated, requireAdmin
middlewares/fingerprint.js   contrôle IP + user-agent à chaque requête (bonus 2)
stores/SqliteSessionStore.js sessions dans la table sessions (bonus 1)
views/                       pages HTML, menu partagé (partials/sidebar.html), render.js
public/                      batcave.css, register.js
scripts/promote-admin.js     passe un compte en administrateur
```

### Bonus

1. **Sessions persistantes** : les sessions sont écrites dans la table `sessions` de `database.db`. Un redémarrage du serveur ne déconnecte personne.
2. **Empreinte de l'appareil** : l'IP et le user-agent sont enregistrés au login. S'ils changent en cours de session, le serveur affiche une alerte dans la console, détruit la session et répond 401. Dans Docker, toutes les requêtes venues du PC ont la même IP (la passerelle Docker) : seul le user-agent fait la différence.
3. **Journal d'audit** : les événements `LOGIN`, `LOGOUT` et `FRAUD` sont enregistrés dans `connexions_audit` et consultables par les administrateurs sur `/admin/audit`.
