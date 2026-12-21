# Solar Monorepo

Monorepo Node.js avec plusieurs services :

- `apps/web` – Front-end Next.js
- `apps/api` – API REST Fastify (Prisma/MySQL)
- `apps/ws` – Service WebSocket Socket.IO
- `apps/voice` – SFU voix basé sur Mediasoup
- `apps/storage` – Service de stockage

---

## 🛠 Procédure d'Installation

Cette application est destinée aux bénévoles enregistrés d'une ONG. Le processus d'inscription n'est pas ouvert au
public. Un outil de configuration est fourni pour créer le premier compte administrateur.

### Prérequis

- Node.js 20+
- MySQL 8+
- Redis (optionnel, sauf pour le scale-out WS)

### 1. Installation des dépendances

```bash
npm install
```

### 2. Configuration de l'environnement

Créez un fichier `.env` à la racine du projet.

Configuration minimale :

```env
# URL du Front-end
NEXT_PUBLIC_APP_URL=http://localhost:3000

# URL WebSocket
NEXT_PUBLIC_WS_URL=ws://localhost:5000

# Base de données (MySQL)
DATABASE_URL="mysql://utilisateur:motdepasse@localhost:3306/solar"

# Clé secrète pour l'authentification
BETTER_AUTH_SECRET=une_cle_secrete_tres_longue

# Secrets obligatoires. Entre parenthèses : les services qui refusent de démarrer sans eux.
# Signature des connexions invitées du widget (API, WebSocket)
WS_GUEST_SECRET=une_cle_secrete_aleatoire_pour_les_ws
# Communications internes entre services (API, WebSocket, vocal ; le web refuse les liens de désinscription sans elle)
INTERNAL_API_SECRET=une_autre_cle_secrete_aleatoire
# Pseudonymisation des identifiants Discord (API). Ne jamais la changer ensuite.
DISCORD_ID_HASH_SECRET=encore_une_cle_secrete_aleatoire
# Diffusion d'événements vers le serveur WebSocket (/broadcast) (API, WebSocket, vocal, web)
WS_BROADCAST_SECRET=une_cle_secrete_aleatoire_pour_la_diffusion
# Accès du web au service de stockage (pièces d'identité, casiers) (stockage, web)
STORAGE_SECRET=une_cle_secrete_aleatoire_pour_le_stockage
# Adresse interne du stockage vue par le web (jamais exposée au navigateur, qui passe par /api/files)
STORAGE_INTERNAL_URL=http://127.0.0.1:3004

# Service vocal (salon vocal de la permanence, tickets vocaux)
# Adresse du service vocal pour le navigateur, et pour l'API (interne)
NEXT_PUBLIC_VOICE_URL=http://localhost:3003
VOICE_INTERNAL_URL=http://127.0.0.1:3003
# Adresse publique du serveur vocal (celle que les navigateurs joignent) et ports audio UDP/TCP à ouvrir
MEDIASOUP_ANNOUNCED_IP=127.0.0.1
MEDIASOUP_MIN_PORT=40000
MEDIASOUP_MAX_PORT=40100

# Bot Discord (apps/bot) : il se configure dans Solar, rien à ajouter ici. Voir « Bot Discord » plus bas.

# docker-compose (développement local uniquement) : mots de passe MySQL et Redis
MYSQL_ROOT_PASSWORD=un_mot_de_passe_mysql_local
REDIS_PASSWORD=un_mot_de_passe_redis_local

# Seulement derrière un reverse proxy : les adresses ou sous-réseaux des proxys ("loopback" si le proxy
# tourne sur la même machine, ou "10.0.0.1, 10.0.0.0/8"), ou "true". Un nombre de sauts n'est plus accepté.
# Si l'API est exposée directement, laisser commenté : sinon n'importe qui choisit son adresse IP
# avec X-Forwarded-For et contourne les limites par IP.
# TRUST_PROXY=loopback
# Hôtes autorisés pour les images distantes (POST /v1/image), séparés par des virgules
IMAGE_ALLOWED_HOSTS=

# Configuration Email (Resend)
RESEND_API_KEY=re_your_key

# Options d'administration
HIDE_EMAILS_IN_ADMIN=true # Masque les emails dans l'onglet admin (u***@domain.com)
```

### Proxy inverse (Traefik)

Si l'app est servie derriere Traefik, assurez-vous que les services utilisent la meme origine publique pour
l'emission et la validation des JWT :

```env
# URL publique (doit correspondre au domaine https public)
NEXT_PUBLIC_APP_URL=https://solar.example.org
BETTER_AUTH_URL=https://solar.example.org

# URL interne pour que les services puissent joindre Better Auth
INTERNAL_AUTH_URL=http://web:3000

# Base API publique si Traefik route /v1 vers l'API
NEXT_PUBLIC_API_URL=https://solar.example.org

# CORS API (liste d'origines separees par des virgules)
API_CORS_ORIGIN=https://solar.example.org,https://beta.letrefle.org

# Web et serveur WebSocket : l'adresse du client est la dernière de X-Forwarded-For (celle que Traefik
# ajoute), en sautant les adresses listées ici, séparées par des virgules. C'est elle que limitent les
# formulaires publics, la connexion et les essais de clés. Défaut : 127.0.0.1,::1. N'ajoutez que les
# adresses d'autres proxys qui, après Traefik, ajoutent eux aussi une adresse à X-Forwarded-For.
TRUSTED_PROXIES=127.0.0.1,::1
```

Sans `docker` (pm2, `npm run start:all`), aucun service ne reçoit `NODE_ENV` : ajoutez `NODE_ENV=production`
à l'environnement de pm2 ou au `.env`. Le web le fixe lui-même au build ; les cookies du widget passent aussi en
`Secure` dès que `BETTER_AUTH_URL` ou `NEXT_PUBLIC_APP_URL` commence par `https://`.

### Autres options

Toutes facultatives.

| Variable | Service | Effet |
|---|---|---|
| `NODE_ENV` | tous | `production` en production (voir ci-dessus) |
| `REDIS_URL` | WebSocket | Plusieurs instances du serveur WebSocket, reliées par Redis |
| `WS_CORS_ORIGIN`, `VOICE_CORS_ORIGIN` | WebSocket, vocal | Origines autorisées (défaut : `NEXT_PUBLIC_APP_URL`, sinon toutes) |
| `WS_RELAX_JWT` | WebSocket | `true` : ne vérifie plus l'émetteur ni l'audience des JWT (dépannage seulement) |
| `NEXT_PUBLIC_WS_HOST`, `NEXT_PUBLIC_WS_TRANSPORTS`, `NEXT_PUBLIC_WS_REJECT_UNAUTHORIZED` | web (au build) | Connexion du navigateur au serveur WebSocket ; `NEXT_PUBLIC_WS_URL` l'emporte sur `NEXT_PUBLIC_WS_HOST` |
| `WS_HOST`/`WS_PORT`, `API_HOST`/`API_PORT`, `VOICE_HOST`/`VOICE_PORT`, `STORAGE_HOST`/`STORAGE_PORT` | chacun | Adresse d'écoute |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | web, api | Connexion avec Discord ; l'écoute dans Discord si le bot est cette application |
| `GROQ_API_KEY` | web | Résumé automatique des offres de recrutement (modèle choisi dans Configuration › Site public) |
| `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | web | Entretiens sur Microsoft Teams : application Entra ID avec la permission d'application `Calendars.ReadWrite` (consentement administrateur) |
| `HELLOASSO_CLIENT_ID`, `HELLOASSO_CLIENT_SECRET`, `HELLOASSO_ORGANIZATION_SLUG` | web | Dons et paiements de la boutique (`/boutique`) |
| `HELLOASSO_API_URL` | web | Facultatif : `https://api.helloasso-sandbox.com` pour essayer les paiements avec des cartes de test (production par défaut) |
| `NEXT_PUBLIC_KLIPY_KEY` | web (au build) | GIF dans le chat (clé « Web » du Partner Panel de KLIPY ; l'API de Tenor a fermé en juin 2026) |
| `NEXT_PUBLIC_GOOGLE_ADS_ID` | web (au build) | Balise Google Ads des pages publiques (Ad Grants), ex. `AW-17667230207` : sans elle, ni balise ni bandeau cookies. Chargée seulement après consentement, jamais dans `/app`, `/auth`, `/settings` ni le chat |
| `NEXT_PUBLIC_GADS_LABEL_DONATION`, `NEXT_PUBLIC_GADS_LABEL_APPLICATION`, `NEXT_PUBLIC_GADS_LABEL_WAITLIST`, `NEXT_PUBLIC_GADS_LABEL_DISCORD` | web (au build) | Libellés des conversions « Don », « Candidature bénévole », « Liste d'attente bénévole » et « Clic Rejoindre le Discord » (le `send_to` est `ID/libellé`) ; une conversion sans libellé n'est pas envoyée |
| `NEXT_PUBLIC_SEO_ENABLED` | web (au build) | Indexation par les moteurs de recherche |
| `DISCORD_SYNC_INTERVAL_HOURS` | API | Synchronisation des profils Discord de l'équipe (défaut : 6) |
| `DEV_SKIP_TWO_FACTOR` | API, web | `true` : un compte administrateur fonctionne sans double authentification. Développement seulement : ignoré si `NODE_ENV=production` ou si le site est servi en `https` |

Fonctions désactivées par défaut, que rien dans Solar n'utilise : ne les activez (`true`) que pour un client qui en a
besoin.

| Variable | Ouvre |
|---|---|
| `AUTH_API_KEY_ENDPOINTS` | Création et gestion de clés d'API par les comptes (`/api/auth/api-key/*`) |
| `AUTH_USERNAME_SIGN_IN` | Connexion par nom d'utilisateur |
| `AUTH_ORGANIZATIONS` | Organisations Better Auth |
| `AUTH_BEARER_TOKENS` | Session envoyée en `Authorization: Bearer` |
| `API_DOCS` | Référence de l'API sur `/docs` |
| `API_LEGACY_CHANNEL_LIST` | Ancienne route `POST /v1/channels` |
| `API_USER_PROFILE_ROUTE` | `GET /v1/users/:id` |
| `API_WS_GUEST_ROUTE` | `POST /v1/ws/guest` |

### 3. Initialisation de la base de données

```bash
npm run generate
# Si c'est une nouvelle installation :
# npx prisma db push
```

### 4. Création du compte Administrateur

Utilisez l'outil de configuration pour créer le premier compte administrateur. Ce compte vous permettra ensuite
d'inviter d'autres membres.

```bash
npm run setup:admin
```

Suivez les instructions à l'écran pour saisir le nom, l'email et le mot de passe de l'administrateur.

### 5. Lancement de l'application

En mode développement :

```bash
npm run dev:all
```

L'application sera accessible sur `http://localhost:3000`.

---

## 🚀 Utilisation (Docker Compose)

Pour lancer toute la stack avec Docker :

```bash
npm run compose:up
```

Ce fichier sert uniquement au développement local : serveurs de développement, dépôt monté, ports limités à `127.0.0.1`. Il demande `MYSQL_ROOT_PASSWORD` et `REDIS_PASSWORD` dans le `.env`. Ne jamais l'utiliser pour déployer.

---

## 🤖 Bot Discord

Le bot (`apps/bot`) permet aux usagers du serveur Discord d'ouvrir et de suivre leur écoute en messages privés, comme
avec l'ancien bot ; les bénévoles répondent dans Solar. Il ne garde aucune donnée : les écoutes en cours et les
messages à remettre sont lus dans Solar, ce qui lui permet de reprendre après un redémarrage ou une coupure.

- **Ouverture et fermeture** : elles suivent le planning de Solar (une écoute ne peut être ouverte que pendant une
  permanence). Le bot modifie le même message du salon d'ouverture (texte et bouton « Ouvrir une écoute »), et annonce
  l'ouverture si un salon d'annonce est choisi.
- **Écoute** : messages privés relayés dans les deux sens, sans identifier le bénévole, avec les réponses à un message
  et les réactions (emojis Unicode ; les réactions des bénévoles apparaissent comme celles du bot) ; indicateur de saisie ;
  fermeture par l'usager (bouton « Fermer l'écoute ») ou par le bénévole ; lien d'appel quand le bénévole passe en vocal.
- **Sans le serveur** : le bot s'ajoute aussi au compte Discord de chacun (« Ajouter à mon compte » sur son profil,
  ou le lien « Sur un compte » de la page d'administration, à partager). La commande `/ecoute` ouvre alors une écoute
  depuis ses messages privés, et `/fermer` la ferme ; elles marchent aussi sur le serveur. Au démarrage, le bot
  enregistre ces commandes et active lui-même l'installation sur un compte (portail développeurs, Installation >
  User Install).
- **Écoute dans Discord (Activité, prototype)** : l'écoute a lieu uniquement dans une page de Solar affichée dans
  Discord (`apps/web/app/discord/activity`), jamais en messages privés : Discord ne garde aucun message de l'écoute.
  Elle ne se lance que dans les messages privés du bot (`/ecoute`, « Ouvrir une écoute », « Ouvrir l'écoute ») ; la
  commande « Lancer » des Activités y est limitée au démarrage du bot, et la page refuse de s'ouvrir sur un serveur,
  où Discord montrerait aux membres qui l'a lancée. Depuis le serveur, « Ouvrir une écoute » ouvre l'écoute et
  renvoie vers les messages privés du bot, où « Ouvrir l'écoute » l'affiche. Le bot ne prévient que par un message
  sans contenu (« un bénévole t'a répondu », bouton pour rouvrir l'écoute), remplacé à chaque réponse. Ce que la
  personne écrit encore au bot en privé pendant une écoute est transmis au bénévole, avec un rappel d'écrire dans
  l'écoute ; sans écoute, le bot explique que les messages privés ne sont plus lus. Si Discord ne peut pas afficher
  l'Activité, le bot renvoie vers l'application Discord ou le site, jamais vers les messages privés. À la fermeture,
  le bot supprime ses propres messages de la conversation privée (ceux de la personne ne peuvent être supprimés que
  par elle). Le trafic passe par le relais de Discord (`<id>.discordsays.com`), qui masque l'adresse IP de la
  personne. **À activer en production seulement une fois l'Activité configurée** pour le bot de production : sans
  elle, plus aucune écoute ne peut s'ouvrir depuis Discord.
  Mise en place sur le portail développeurs : **Activities > Settings**, activer les Activités (et iOS / Android) ;
  **Activities > URL Mappings** : `/` vers le site, `/api` vers l'API et `/ws` vers le service temps réel (sans
  `https://` ; la page les appelle par `/.proxy/api` et `/.proxy/ws`). Discord ouvre la racine avec `frame_id` et
  `instance_id` : le site y sert alors l'écoute (`next.config.ts`). En local, `cloudflared tunnel --url
  http://localhost:3000` (puis 3001 et 3002) donne trois adresses publiques à y mettre ; puis, si le bot
  n'est pas l'application de `DISCORD_CLIENT_ID` (dont le `DISCORD_CLIENT_SECRET` sert alors), coller le **secret
  client** de l'application du bot (onglet OAuth2) dans Administration > Paramètres > Bot Discord. Aperçu des écrans hors de
  Discord : `/discord/activity?preview=welcome` (ou `closed`, `waiting`, `chat`, `ended`, `error`).
- **Non pris en charge pour l'instant** : images (#301), signalements et levée d'anonymat (#302).

**Mise en place** : dans **Administration > Paramètres, section Bot Discord**, « Configurer le bot » guide pas à pas :

1. Solar crée le compte du bot et sa clé d'accès (rien à copier).
2. Vous collez le jeton du bot, pris sur le [portail développeurs Discord](https://discord.com/developers/applications)
   (onglet Bot, « Reset Token »). Solar le vérifie auprès de Discord et le garde chiffré dans la base.
3. Vous choisissez le serveur ; si le bot n'y est pas, le bouton « Ajouter le bot à un serveur » ouvre l'invitation
   Discord avec les permissions nécessaires, et le serveur apparaît ensuite tout seul.
4. Vous choisissez les salons dans des listes, et le message d'ouverture parmi ceux du bot (ou un nouveau message).

Le service du bot n'a besoin d'aucune variable propre : il demande sa configuration à l'API avec
`INTERNAL_API_SECRET` (déjà présent pour les autres services), toutes les 30 secondes, et redémarre de lui-même quand
le jeton, le serveur ou la clé changent. Les changements de salons s'appliquent tout de suite. Le jeton est chiffré
avec une clé dérivée de `INTERNAL_API_SECRET` : si ce secret change, il faut indiquer à nouveau le jeton.

Sans configuration dans Solar, ou quand l'API ne répond pas ou répond une erreur, le bot reprend l'ancienne
configuration du `.env` si elle est complète
(`DISCORD_TOKEN`, `DISCORD_GUILD_ID`, `SOLAR_BOT_API_KEY`, et les salons `DISCORD_OPENING_CHANNEL_ID`,
`DISCORD_OPENING_MESSAGE_ID`, `DISCORD_ANNOUNCE_CHANNEL_ID`, `DISCORD_HELP_CHANNEL_ID`).
Seules les adresses vues par le bot peuvent avoir besoin d'être ajustées :

```env
API_BASE_URL=http://localhost:3001
WS_INTERNAL_URL=http://localhost:5000
```

Sur le portail développeurs Discord, le bot n'a besoin d'aucun intent privilégié, sauf « Message Content » quand le
chat bénévoles est relié à un salon. L'invitation lui donne seulement : voir les salons, envoyer des messages et des
liens intégrés, lire l'historique, gérer les webhooks (chat bénévoles), et ses commandes. Les appels vocaux se font dans Solar
(le bot envoie le lien en message privé) : le bot ne gère aucun salon vocal sur Discord.

**Équipe de la page d'accueil** : dans Administration > Paramètres, section Équipe, une personne peut être importée
depuis Discord par son identifiant, ou son profil lié à un compte Discord. Son pseudo sur le serveur et sa photo sont
alors repris et tenus à jour par l'API (toutes les `DISCORD_SYNC_INTERVAL_HOURS` heures, 6 par défaut), avec le même
bot et le même serveur. Modifier le nom ou la photo à la main les personnalise (ils ne suivent plus
Discord) ; « Resynchroniser » les reprend de Discord. Les photos sont copiées dans la base : les visiteurs du site ne
contactent jamais Discord.

---

## 🔒 Authentification et Accès

L'accès à la partie connectée de l'application se fait uniquement sur invitation. Une fois le premier administrateur
créé via l'outil de configuration, celui-ci peut gérer les membres et les invitations depuis l'onglet "Utilisateurs".

---

## 🎨 Identité visuelle : Solar ou Le Trèfle 2.0

Deux logos, deux usages :

- **Solar** (le trèfle dans son orbite), l'outil des bénévoles : l'espace `/app` du site, sa connexion
  (`/auth`), le site installé comme application, l'app mobile (icônes, écrans de démarrage, notifications,
  connexion) et l'app de bureau (icônes, installateurs, zone de notification). Fichiers dans
  `apps/web/public/solar/`, `apps/mobile/assets/images/` et `apps/desktop/src-tauri/icons/`, tirés du kit
  d'identité Solar (couleur sur fond clair, négatif sur fond sombre, symbole « petite-taille » sous 32 px).
- **Le Trèfle 2.0**, l'association : le site public (accueil, pages, favicon), les e-mails et newsletters, les
  annonces de recrutement, et la page d'appel où une personne rejoint un bénévole.

Sur le site, `constructMetadata({brand: "solar"})` (`apps/web/lib/metadata.ts`) donne à une page les icônes de
Solar et son manifeste d'application ; sans `brand`, ce sont ceux de l'association.

## 📜 Scripts utiles

- `npm run dev:all` : Lance tous les services en mode dev.
- `npm run setup:admin` : Outil de création du premier administrateur.
- `npm run create:review-account -- --email <adresse>` : Crée (ou remet en état, avec un nouveau mot de passe) un compte de test pour les équipes de validation des stores (App Review d'Apple, Google Play), à renseigner dans App Store Connect > Informations pour la validation de l'app. C'est un bénévole ordinaire (rôle « Bénévole Écoutant », ou `--role "…"` sans droit de gestion, donc sans double authentification), ses pièces comptées comme reçues, les documents et la notice déjà signés : il ouvre l'application tout de suite. Le mot de passe est généré et affiché une seule fois (ou `--password "…"`, 12 caractères au moins). À supprimer après la validation : `--email <adresse> --delete`. Sur le serveur, depuis le dossier de la version en service.
- `npm run reset:owner-2fa` : Retire la double authentification du compte propriétaire (application d'authentification et codes de secours perdus) et le déconnecte partout. Sur un serveur compilé : `node apps/api/dist/scripts/reset-owner-2fa.js`.
- `npm run db` : Réinitialise la base de données (Attention : destructif).
- `npm run build:all` : Compile tous les services pour la production.
- `npm run dev:bot` : Lance uniquement le bot Discord.
- `npm run dev:desktop` : Lance l'application de bureau sur le serveur local (`http://localhost:3000`). Voir [apps/desktop/README.md](apps/desktop/README.md) (Rust requis).
- `npm run build:desktop` : Construit l'installateur de l'application de bureau, branchée sur le serveur de production.

## Branches

- **Branches de travail** : une par fonction ou par lot (ex. `1.1.0`, `fix/…`), partant de `beta`.
- **`beta`** : tout y est fusionné et testé ensemble ; les mises à jour de Dependabot y arrivent aussi.
- **`stable`** : ce qui est en production. Une fois `beta` testée et approuvée, la pull request `beta` → `stable`
  la publie (voir ci-dessous) ; chaque fusion dans `stable` est déployée.

## Versions, vérifications et publication (GitHub Actions)

**Une seule version pour tout Solar** (site, services, app de bureau, apps iPhone, iPad et Android), gardée identique partout par
[`scripts/version.mjs`](scripts/version.mjs) : `npm run version:check` la vérifie, et chaque pull request aussi.

**Publier une version**, sans rien changer à la main :

1. *Actions* → *Release* → *Run workflow* → choisir **patch** (corrections), **minor** (nouvelles fonctions) ou
   **major** (grands changements). La version change partout dans un commit sur `beta`, et la pull request
   `beta` → `stable` s'ouvre si elle n'existe pas.
2. Fusionner cette pull request comme d'habitude. Sur `stable`, une version encore jamais publiée devient une
   **release GitHub** (`vX.Y.Z`, notes tirées des pull requests fusionnées), avec les **installateurs de bureau**
   (Windows et macOS) attachés. Les **apps mobiles** suivent d'elles-mêmes : nouvelle version, donc nouveau build
   TestFlight (iPhone, iPad) et nouvel APK Android ajouté à la release (`Solar-Android.apk`).

En local, la même chose : `npm run version:bump -- minor`.

**Les workflows** (`.github/workflows/`) :

| Workflow | Quand | Ce qu'il fait |
|---|---|---|
| *PR checks* | chaque pull request vers `stable` ou `beta` | build, tests, ESLint et versions, TypeScript, audit npm, revue des dépendances ; l'app mobile et l'app de bureau seulement quand leur dossier change |
| *Release* | à la main, puis à chaque fusion dans `stable` | version, release GitHub et installateurs (ci-dessus) |
| *Desktop installers* | appelé par *Release*, ou à la main | installateurs Windows et macOS (voir `apps/desktop/README.md`) |
| *Apps mobiles* | chaque fusion dans `stable` qui touche `apps/mobile` | mise à jour à distance, ou build TestFlight et APK Android sur la release (voir `apps/mobile/README.md`) |
| *Deploy* | chaque fusion dans `stable` (hors apps mobile et bureau) | met `stable` en service sur le serveur de production, avec retour automatique à la version précédente en cas d'échec (voir [`scripts/deploy/README.md`](scripts/deploy/README.md)) |

Les secrets dans le code sont surveillés par **GitGuardian** (application installée sur le dépôt). **Dependabot**
propose sur `beta` chaque semaine les mises à jour npm, et chaque mois celles des actions GitHub et de l'app de bureau (Rust).

**Secrets du dépôt à créer une fois** (*Settings* → *Secrets and variables* → *Actions*, ou `gh secret set`) :
`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (déploiement, donnés par
`scripts/deploy/install.sh`), `EXPO_TOKEN` (apps mobiles), et pour signer l'app Mac `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`,
`APPLE_SIGNING_IDENTITY`, `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8`. Sans eux, les workflows
tournent quand même : rien n'est déployé, les apps mobiles ne sont pas publiées, l'app Mac n'est pas signée.

**Installer un serveur** (Node, MySQL, Traefik et HTTPS, Solar sous pm2, déploiement automatique) : une commande,
voir [`scripts/deploy/README.md`](scripts/deploy/README.md).

