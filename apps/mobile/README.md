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

Production par défaut (`https://letrefle.org`, l'API sur `api.letrefle.org`, le temps réel sur `ws.letrefle.org`, le vocal sur `voice.letrefle.org`). Pour un build de développement branché sur le serveur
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

Une correction du code de l'app (écrans, textes, logique) part en quelques minutes, sans TestFlight. C'est
**automatique** : à chaque fusion dans `stable` qui touche `apps/mobile`, le workflow GitHub *Apps mobiles* choisit
lui-même (voir plus bas). À la main, si besoin :

```bash
npm run update:preprod -- "Ce qui change"
```

Le script (`scripts/publish-update.mjs`) publie iOS puis Android, et **refuse** de publier quand aucun build installé
n'a l'empreinte de la mise à jour : elle n'atteindrait personne. `npm run update:check` dit seulement si une mise à
jour passerait. Les testeurs la reçoivent en rouvrant l'app (elle est téléchargée au lancement et appliquée au
suivant). Paramètres → Mise à jour montre celle qui tourne, et la touche en cherche une plus récente.

Une mise à jour n'atteint que les builds de la **même empreinte native** (`runtimeVersion` : `fingerprint` dans
`app.json`) : Expo calcule cette empreinte à partir des bibliothèques natives, des permissions, des plugins, de la
version d'Expo et de la version de l'app, et des scripts de `package.json`. Une mise à jour ne peut donc jamais
envoyer du code à un build qui n'a pas ce qu'il attend ; un changement natif demande un nouveau build, que le
workflow lance lui-même.

Les tests de bout en bout (`maestro/`) tournent sur un émulateur Android à chaque pull request qui touche l'app
(workflow GitHub *Apps mobiles — tests de bout en bout*). Ceux qui se connectent demandent un compte de test dans
les secrets `MAESTRO_TEST_EMAIL` et `MAESTRO_TEST_PASSWORD`.

## Publier sur l'App Store (diffusion non répertoriée)

Pour les bénévoles, sans la limite de 90 jours de TestFlight : l'app est validée par Apple puis diffusée
« non répertoriée » (introuvable dans la recherche de l'App Store, installable par le lien). Les builds de
production lisent l'environnement **production** d'expo.dev, vide : ils prennent les adresses par défaut
du code, celles de la production (section Serveur).

### 1. Le serveur

- `stable` déployé, avec la page `https://letrefle.org/confidentialite/benevoles` (politique de
  confidentialité de la fiche) en ligne.
- **La démo pour la review**, démarrée : `solar-demo start` sur le serveur (mise en place une fois :
  `scripts/deploy/README.md`, « Démo pour la review App Store »). Les validateurs se connectent avec
  `review@demo.letrefle.org` : l'app passe d'elle-même sur la démo, avec ses données inventées, et ils
  peuvent tout essayer sans toucher aux vraies données. Son mot de passe : `solar-demo status` (dans
  `shared/demo.env`).

### 2. Le build et l'envoi

```powershell
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios --latest
```

L'envoi demande la clé App Store Connect (questions interactives) : le lancer depuis un terminal.

### 3. La fiche (`store.config.json`)

Titre, sous-titre, description, mots-clés, catégories, classification par âge et notes pour les
validateurs (en anglais) sont dans `store.config.json`. Le contact pour la validation et le compte de test
ne sont pas commités : `store.config.js` les lit dans l'environnement au moment de l'envoi.

```powershell
$env:REVIEW_FIRST_NAME = "…"; $env:REVIEW_LAST_NAME = "…"; $env:REVIEW_EMAIL = "…"; $env:REVIEW_PHONE = "+33 …"
$env:REVIEW_DEMO_PASSWORD = "<DEMO_REVIEW_PASSWORD de shared/demo.env>"   # REVIEW_DEMO_EMAIL : review@demo.letrefle.org par défaut
npx eas-cli@latest metadata:push
```

### 4. Dans App Store Connect (ce que `metadata:push` ne fait pas)

- **Captures d'écran** : iPhone 6,9 pouces et iPad 13 pouces (l'app tourne sur iPad), prises avec le
  compte de test, sans données réelles d'écoute.
- **Confidentialité de l'app** (questionnaire) : données liées à l'utilisateur, pour le fonctionnement de
  l'app (*App Functionality*), sans suivi publicitaire (*not used to track*) :
  - Coordonnées : nom, adresse e-mail, numéro de téléphone, adresse postale (dossier administratif) ;
  - Informations sensibles : extrait de casier judiciaire (dossier administratif) ;
  - Contenu utilisateur : messages (écoutes, discussions), photos ou vidéos (pièce d'identité scannée, images
    des discussions), autre contenu (transmissions) ;
  - Identifiants : identifiant utilisateur ;
  - Autres données : date de naissance (dossier administratif).
  Ni publicité, ni outil d'analyse ou de rapports de plantage. Les appels vocaux passent en direct sans être
  enregistrés : pour Apple, ce n'est pas une donnée « collectée » (rien n'est gardé après l'appel).
- **Suppression du compte** (règle 5.1.1(v)) : dans l'app, Paramètres › Supprimer mon compte ; c'est dit
  dans les notes pour les validateurs.
- **Disponibilité** : pas la Chine continentale (CallKit y est interdit par Apple).
- **Classification par âge** : envoyée par `metadata:push` ; vérifier les réponses (thèmes sensibles
  occasionnels, messagerie, contenus des utilisateurs, sujets de santé et de bien-être).
- **Distribution** : prix gratuit ; dans *Disponibilité*, les pays (au moins la France).
- Choisir le build envoyé, puis *Ajouter pour vérification*. La publication est manuelle
  (`automaticRelease: false`) : une fois l'app acceptée, la publier quand la diffusion non répertoriée est
  accordée.

### 5. La diffusion non répertoriée

La demander à Apple avec le formulaire « Unlisted App Distribution » (developer.apple.com/support/unlisted-app-distribution),
avant ou après la validation, avec l'identifiant de l'app (6749146710). Une fois accordée, le lien de l'App
Store de Solar est à transmettre aux bénévoles. Arrêter ensuite la démo : `solar-demo stop` (elle redémarre au besoin pour une autre review).

Les mises à jour sans nouveau build vont aux builds de production par le canal `production`
(`node scripts/publish-update.mjs --channel production --environment production --message "…"`).

## Appareils compatibles

| | Minimum | Par exemple |
|---|---|---|
| iPhone | iOS 16.4 | iPhone 8, X, SE (2ᵉ génération) et suivants |
| iPad | iPadOS 16.4 | iPad 5ᵉ génération, Air 3, mini 5, tous les iPad Pro, et suivants |
| Android | Android 7.0 | téléphones et tablettes depuis 2016, Chromebooks avec les applis Android |

Ces minimums sont ceux de React Native et d'Expo (SDK 58) : l'app n'ajoute aucune exigence au-dessus. Les
descendre voudrait dire revenir à des versions anciennes et plus maintenues de toute la pile.

Les appareils plus anciens (iPhone 6s, 7, SE de 1ʳᵉ génération, iPad Air 2, mini 4…, bloqués en iOS 15) n'ont pas
l'app. Le site demande lui aussi Safari 16.4 (Next.js et Tailwind CSS 4) : sur ces appareils, il faut un autre
appareil, l'app de bureau ou un ordinateur. Sur iOS 16.4 et plus, le site peut aussi être ajouté à l'écran d'accueil
(Safari → Partager → *Sur l'écran d'accueil*) : il s'ouvre alors dans sa propre fenêtre, avec l'icône de Solar.

Les bêtas d'iOS peuvent faire planter l'app : elle est construite avec les outils d'Apple les plus récents, qu'une
ancienne bêta ne suit pas (par exemple les premières bêtas d'iPadOS 27). Mettre l'appareil à jour règle le problème.

## Onglets

**Écoutes**, **Permanence** (la conversation de l'équipe pendant une permanence), **Discussion** (la
« Discussion BE libre » du site, ouverte à tous les bénévoles, en dehors des permanences), **Planning** et
**Paramètres**, sur tous les appareils ; sur grand écran, **Historique** et **Statistiques** en plus (ci-dessous).

## iPad et grands écrans

Les mêmes builds tournent sur iPad (`supportsTablet`), en plein écran et dans toutes les orientations. Sur une
fenêtre d'au moins 700 points de large (iPad, même mini, tablette Android, Chromebook) :

- **Écoutes** montre la liste à gauche et l'écoute choisie à droite, comme Mail ou Messages ;
- **Planning** montre le calendrier (et les demandes à traiter) à gauche, les permanences du jour choisi à
  droite ;
- deux onglets du site s'ajoutent, pour qui en a la permission : **Historique** (les écoutes terminées, cherchables par numéro, bénévole ou catégorie, relues à droite) et
  **Statistiques** (chiffres, écoutes sur la période, catégories et retours des personnes) ;
- les listes, les fiches et les conversations s'arrêtent à une largeur de lecture confortable (720 points),
  centrées.

La gestion (bénévoles, rôles, réglages, recrutement, newsletter) reste sur le site et l'app de bureau.

En Split View étroit, l'iPad reprend la présentation du téléphone. Le tout est réglé dans
[`src/lib/layout.ts`](src/lib/layout.ts).

## Android (téléphones, tablettes, Chromebooks)

Pas de Play Store : l'app est distribuée en **APK**, signé par EAS (la clé de signature est gardée sur expo.dev ;
la perdre empêcherait de mettre à jour les installations existantes).

- **Télécharger** la dernière version :
  https://github.com/Le-Trefle-2-0/Solar/releases/latest/download/Solar-Android.apk
- **Installer** : ouvrir le fichier sur le téléphone, puis autoriser l'installation d'applications depuis le
  navigateur ou le gestionnaire de fichiers quand Android le demande. Les versions suivantes s'installent par-dessus
  (même signature) ; les corrections de code arrivent seules, à distance, comme sur iPhone.
- **Construire à la main** : `npm run build:android:preprod` (lien de téléchargement sur expo.dev à la fin).

**Chromebooks** : l'APK s'y installe seulement après avoir activé le débogage ADB (*Paramètres* → *Développeurs* →
*Environnement de développement Linux* → *Développer des applications Android*). Plus simple : le **site
s'installe comme une application** (Chrome → icône d'installation dans la barre d'adresse, ou menu → *Caster,
enregistrer et partager* → *Installer la page en tant qu'application*), avec sa fenêtre et son icône, toujours à
jour.

**Les appels en arrière-plan** : pendant un appel, un service Android de premier plan (type micro), avec une
notification « Appel en cours » qui ramène à l'appel, garde le micro et le son quand l'écran s'éteint ou que l'on
change d'app ([`modules/call-service`](modules/call-service), un module natif de ce dossier). Sur iPhone, CallKit
fait la même chose.

Ce qui manque encore sur Android :

- **Les notifications push** demandent un projet Firebase (gratuit) : son fichier `google-services.json` dans
  `apps/mobile` (`android.googleServicesFile` dans `app.json`) et sa clé de compte de service FCM v1 envoyée sur
  EAS (`npx eas-cli@latest credentials -p android`). Sans eux l'app fonctionne, sans notifications.
- **La Live Activity** et le widget sont propres à l'iPhone.

## Automatisation (GitHub Actions)

Le workflow [`mobile.yml`](../../.github/workflows/mobile.yml), à chaque fusion dans `stable` qui touche
`apps/mobile` (ou à la main : *Actions* → *Apps mobiles* → *Run workflow*), pour iOS et Android séparément :

- **même empreinte native qu'un build existant** : une mise à jour à distance sur le canal `preprod` ;
- **nouvelle empreinte** (changement natif, ou nouvelle version de Solar) : un build `preprod`. iOS : envoyé sur
  TestFlight. Android : un APK, ajouté à la release GitHub de la version sous le nom `Solar-Android.apk`
  ([`scripts/mobile/attach-apk.sh`](../../scripts/mobile/attach-apk.sh)).

Les numéros de build augmentent tout seuls (EAS) ; la version (`1.0.0`) est celle de tout Solar, changée par le
workflow *Release* (voir le README principal).

Une fois pour toutes :

1. **Le jeton Expo** : [expo.dev → Access tokens](https://expo.dev/settings/access-tokens) → *Create token*, puis
   `gh secret set EXPO_TOKEN -R Le-Trefle-2-0/Solar` (coller le jeton).
2. **La clé App Store Connect sur EAS**, pour que l'envoi sur TestFlight marche aussi depuis GitHub (le fichier
   `.p8` n'est que sur votre ordinateur) : dans `apps/mobile`, `npx eas-cli@latest credentials -p ios` →
   *App Store Connect: Manage your API Key* → *Set up your project to use an API Key for EAS Submit* → choisir la
   clé existante (`7KPMQ3PNJ9`, fichier `~/.appstoreconnect/AuthKey_7KPMQ3PNJ9.p8`). `npm run build:ios:preprod`
   l'utilise ensuite aussi depuis l'ordinateur.
