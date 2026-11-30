# Solar pour iPhone, iPad et Android

Application [Expo](https://expo.dev) (React Native, SDK 58) : interface native (barre d'onglets du système,
listes SwiftUI / Jetpack Compose via `@expo/ui`), construite et envoyée sur TestFlight par
[EAS](https://docs.expo.dev/eas/), sans Mac.

Ce dossier **n'est pas** un espace de travail npm de la racine : Expo fixe ses propres versions de React et
React Native. On y installe donc ses dépendances à part (`npm install` dans `apps/mobile`), et toujours avec
`npx expo install <paquet>`.

## Identité

| | |
|---|---|
| Nom sous l'icône | Solar |
| Identifiant iOS / Android | `org.letrefle.solar` |
| App Store Connect | « Solar - Le Trèfle 2.0 » (Apple ID 6749146710) |
| Projet Expo | organisation `le-trefle-2-0`, projet `solar` |
| Numéros de build | gérés par EAS (`appVersionSource: remote`), à partir de 100 |

## Serveur

Production par défaut (`https://solar.letrefle.org`). Pour un build de développement branché sur le serveur
local, `EXPO_PUBLIC_SOLAR_URL` donne l'adresse de l'ordinateur **sur le réseau local** (un téléphone ne
voit pas son `localhost`), par exemple `http://192.168.1.20:3000`.

Les builds de pré-production lisent leurs adresses dans l'environnement **preview** du projet sur expo.dev
(et non dans les fichiers `.env` de l'ordinateur) :

| Variable | Pré-production |
|---|---|
| `EXPO_PUBLIC_SOLAR_URL` | `https://letrefle.org` |
| `EXPO_PUBLIC_SOLAR_API_URL` | `https://api.letrefle.org` |
| `EXPO_PUBLIC_SOLAR_WS_URL` | `https://ws.letrefle.org` |
| `EXPO_PUBLIC_SOLAR_VOICE_URL` | `https://voice.letrefle.org` |

Pour les changer : `npx eas-cli@latest env:list --environment preview`, puis `env:update` (ou la page
Environment variables du projet sur expo.dev). Un build ou une mise à jour publiés ensuite les prennent.

## Développer

1. Installer sur l'iPhone le build de développement (TestFlight, voir plus bas) : une seule fois, puis à
   chaque changement natif (nouvelle bibliothèque native, permissions, version d'Expo).
2. Lancer le serveur de développement sur l'ordinateur, sur le même Wi-Fi que l'iPhone :

   ```bash
   npm start
   ```

3. Dans l'app Solar de développement, choisir ce serveur : chaque modification du code s'affiche en quelques
   secondes.

Avant de livrer : `npm run typecheck` et `npx expo-doctor`.

## Construire pour TestFlight

```bash
npm run build:ios:dev     # build de développement, envoyé sur TestFlight
```

La construction se fait dans le cloud d'Expo ; un e-mail d'Apple prévient quand le build est disponible
dans TestFlight. La clé App Store Connect reste sur l'ordinateur de qui lance le build (jamais dans le dépôt).

## Publier une version de test (pré-production)

Une version complète, branchée sur le serveur de pré-production, pour les bénévoles testeurs.

### 1. Le serveur

Avant le premier build, le serveur en ligne doit avoir :

- **Le code et la base à jour** : `npm ci`, `npx prisma migrate deploy` (tables `push_device`,
  `permanence_reminder` et `live_activity_token`), `npm run build:all`, puis redémarrer tous les services.
- **HTTPS partout** : le site, l'API, le WebSocket et le vocal. Sans HTTPS, ni le micro ni le widget ne
  fonctionnent dans les navigateurs.
- **Les adresses** du `.env` (voir le README principal) : `BETTER_AUTH_URL` et `NEXT_PUBLIC_APP_URL` =
  `https://letrefle.org`, `NEXT_PUBLIC_API_URL` = `https://api.letrefle.org`, `NEXT_PUBLIC_WS_URL` =
  `https://ws.letrefle.org`, `NEXT_PUBLIC_VOICE_URL` = `https://voice.letrefle.org`, et `NODE_ENV=production`.
  Le site doit être recompilé après tout changement d'une variable `NEXT_PUBLIC_*`.
- **Le vocal joignable depuis Internet** : `MEDIASOUP_ANNOUNCED_IP` = l'adresse IP publique du serveur, et la
  plage de ports du vocal (`MEDIASOUP_MIN_PORT`–`MEDIASOUP_MAX_PORT`, 40000–40100 par défaut) ouverte en UDP
  et TCP dans le pare-feu.
- **La Live Activity** (facultatif ; sans elle, l'app tient la Live Activity à jour tant qu'elle est ouverte) :
  la clé APNs (`.p8`) copiée sur le serveur, hors du dépôt, et `APNS_KEY_PATH`, `APNS_KEY_ID`,
  `APNS_TEAM_ID` dans le `.env` de l'API. Pas de `APNS_SANDBOX` : TestFlight utilise les serveurs de
  production d'Apple.
- **Les notifications** passent par le service d'Expo : rien à configurer (`EXPO_ACCESS_TOKEN` seulement si
  l'accès sécurisé aux notifications est activé sur expo.dev).
- **Un compte par testeur**, avec le rôle voulu (invitation depuis l'onglet Utilisateurs).

Vérifications rapides : `https://api.letrefle.org/health` répond `{"status":"ok"}` ; l'API ne journalise
pas « No APNs key » au démarrage (si la clé est prévue).

### 2. Le build

```bash
npm run build:ios:preprod   # build de pré-production, envoyé sur TestFlight
```

Contrairement au build de développement, il contient tout le code de l'app : il ne demande pas de serveur
Metro et fonctionne partout.

### 3. Les testeurs (App Store Connect, onglet TestFlight)

- **Testeurs internes** (jusqu'à 100, sans relecture d'Apple) : la personne doit d'abord être ajoutée dans
  Utilisateurs et accès (rôle « Customer Support » suffit). Puis Internal Testing, un groupe, la personne, et
  le build à cocher.
- **Testeurs externes** (jusqu'à 10 000, par e-mail ou lien public, sans compte App Store Connect) : External
  Testing, un groupe. Le premier build de chaque version passe une relecture d'Apple (souvent moins d'un
  jour), qui demande une description, un e-mail de contact et **un compte de test sur la pré-production**
  pour se connecter.

Chaque testeur installe l'app TestFlight, accepte l'invitation et installe Solar.

### 4. Les corrections, sans nouveau build

Une correction du code de l'app (écrans, textes, logique) part en quelques minutes, sans TestFlight :

```bash
npm run update:preprod
```

Les testeurs la reçoivent en rouvrant l'app (elle est téléchargée au lancement et appliquée au suivant).

Une mise à jour n'atteint que les builds de la **même version** (`version` dans `app.json`). Tout changement
natif (nouvelle bibliothèque native, permission, plugin, version d'Expo) demande donc un nouveau build
**et** une version augmentée (`1.0.0` → `1.0.1`) : sinon une mise à jour enverrait du code à des builds qui
n'ont pas ce qu'il attend.
