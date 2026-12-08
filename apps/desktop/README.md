# Solar pour ordinateur (Windows et macOS)

Une application [Tauri 2](https://tauri.app) : une fenêtre sur l'application web Solar, plus ce qu'un onglet de
navigateur ne sait pas faire :

- **bouton de fermeture (croix)** au choix, dans *Paramètres → Notifications* : « Quitter l'application » (par
  défaut ; sur macOS la fenêtre se ferme et Solar reste dans le Dock, sans rien faire tourner) ou « Réduire en
  arrière-plan » (Solar reste dans la zone de notification, ou la barre des menus sur macOS, et continue de prévenir) ;
- **notifications natives** quand la fenêtre est réduite, derrière une autre ou fermée en arrière-plan : message dans une de mes
  écoutes, écoute qui m'est attribuée, permanence où je suis inscrit·e qui va commencer. Chaque bénévole choisit
  lesquelles dans *Paramètres → Notifications*. Elles ne montrent jamais le contenu d'une écoute ;
- **pas de lancement au démarrage** de l'ordinateur : l'option a été retirée, et une inscription laissée par une
  version précédente est supprimée au lancement suivant (un lancement venu de cette inscription se ferme aussitôt) ;
- **une seule instance**, taille et position de la fenêtre mémorisées ;
- **liens `solar://`** : `solar://app/ticket/<id>` ouvre cette écoute dans l'application ;
- les liens vers d'autres sites s'ouvrent dans le navigateur ;
- **mises à jour automatiques** depuis les releases GitHub (voir plus bas).

L'interface n'est pas embarquée : l'application charge le serveur Solar. Une mise en production du site
profite donc tout de suite à l'application, sans nouvelle version.

## Quel serveur ?

| Commande | Serveur chargé | Pour le changer |
|---|---|---|
| `npm run dev:desktop` | `http://localhost:3000` (le site lancé avec `npm run dev`) | `SOLAR_DEV_URL=http://localhost:3005` |
| `npm run build:desktop` | `https://letrefle.org` | `SOLAR_URL=https://beta.example.org` |

L'adresse est fixée à la compilation (`src-tauri/build.rs`) : une version publiée ne peut pas être redirigée
vers un autre serveur. Seul ce serveur peut appeler les fonctions de l'application ; HTTPS est obligatoire, sauf
pour `localhost`.

## Prérequis

- Node.js et les dépendances du dépôt (`npm install` à la racine).
- [Rust](https://rustup.rs) (stable).
- **Windows** : les « Outils de génération C++ » de Visual Studio et WebView2 (déjà présent sur Windows 10 et 11).
- **macOS** : les outils en ligne de commande Xcode (`xcode-select --install`).

Voir [les prérequis de Tauri](https://tauri.app/start/prerequisites/) pour le détail.

## Développement

```bash
npm run dev            # le site Solar, dans un premier terminal
npm run dev:desktop    # l'application, dans un second
```

La première compilation Rust prend quelques minutes, les suivantes quelques secondes.

```bash
cd apps/desktop/src-tauri && cargo test   # tests du code Rust (liens solar://, origines)
```

En développement :

- sur **Windows**, les notifications portent le nom « PowerShell » tant que l'application n'est pas installée ;
- sur **macOS**, les notifications ne s'affichent qu'avec l'application empaquetée (`npm run build:desktop`).

## Construire les installateurs

### Sur GitHub (Windows et macOS)

Le workflow [`desktop-installers.yml`](../../.github/workflows/desktop-installers.yml) construit les deux sur les
machines de GitHub (gratuit : le dépôt est public) :

- **à chaque nouvelle version** de Solar (workflow *Release*, voir le README principal) : les installateurs sont
  attachés à la release GitHub ;
- **à la main**, pour un essai : onglet *Actions* → *Desktop installers* → *Run workflow*, avec l'adresse du
  serveur (`https://letrefle.org` par défaut). Les installateurs sont alors en bas de la page du run
  (*Artifacts*), gardés 30 jours. Le bouton n'apparaît qu'une fois le workflow sur `stable`.

`Solar-Windows` est un `.exe`, `Solar-macOS` un `.dmg` pour les Mac Apple silicon et Intel.

### Sur cet ordinateur

```bash
SOLAR_URL=https://letrefle.org npm run build:desktop
```

```powershell
$env:SOLAR_URL = "https://letrefle.org"; npm run build:desktop
```

Les fichiers sont dans `apps/desktop/src-tauri/target/release/bundle/` : `nsis/*.exe` sur Windows, `dmg/*.dmg` et
`macos/Solar.app` sur macOS. Chaque système construit le sien.

Les icônes (`src-tauri/icons/`) viennent du logo du site ; pour les refaire : `npm run icons -w apps/desktop`.

## Signature macOS (une fois)

Sans signature, macOS refuse d'ouvrir l'application téléchargée. Avec les secrets ci-dessous, le workflow la signe
avec le certificat « Developer ID Application » du compte développeur et la fait notariser par Apple.

Seul le **titulaire du compte** (Account Holder) peut créer ce certificat. Tout se fait depuis Windows, dans
Git Bash :

1. **La demande de certificat**, avec une clé privée qui reste sur l'ordinateur :

   ```bash
   mkdir -p ~/solar-signing && cd ~/solar-signing
   openssl req -new -newkey rsa:2048 -nodes -keyout developer-id.key -out developer-id.csr \
     -subj "/emailAddress=VOTRE_EMAIL/CN=Le Trefle 2.0/C=FR"
   ```

2. **Le certificat** : [developer.apple.com → Certificates](https://developer.apple.com/account/resources/certificates/add)
   → *Developer ID Application* (profil *G2 Sub-CA*) → envoyer `developer-id.csr` → télécharger
   `developerID_application.cer` dans `~/solar-signing`.

3. **Le fichier `.p12`** (certificat et clé ensemble, protégés par un mot de passe à choisir) :

   ```bash
   cd ~/solar-signing
   openssl x509 -inform DER -in developerID_application.cer -out developer-id.pem
   # Le chiffrement que le trousseau de macOS accepte encore
   openssl pkcs12 -export -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1 \
     -inkey developer-id.key -in developer-id.pem -out developer-id.p12
   openssl x509 -in developer-id.pem -noout -subject   # le nom exact, pour APPLE_SIGNING_IDENTITY
   ```

   Le nom ressemble à `Developer ID Application: Le Trefle 2.0 (ZRWJ69SJ6S)` (la valeur de `CN=`).

4. **Les secrets du dépôt** (avec `gh`, connecté avec un compte administrateur du dépôt). La notarisation utilise
   la clé App Store Connect déjà utilisée par EAS (`apps/mobile/eas.json`) :

   ```bash
   cd ~/solar-signing
   base64 -w0 developer-id.p12 | gh secret set APPLE_CERTIFICATE -R Le-Trefle-2-0/Solar
   gh secret set APPLE_CERTIFICATE_PASSWORD -R Le-Trefle-2-0/Solar          # le mot de passe du .p12
   gh secret set APPLE_SIGNING_IDENTITY -R Le-Trefle-2-0/Solar              # le nom de l'étape 3
   gh secret set APPLE_API_KEY -R Le-Trefle-2-0/Solar --body 7KPMQ3PNJ9
   gh secret set APPLE_API_ISSUER -R Le-Trefle-2-0/Solar                    # ascApiKeyIssuerId de eas.json
   gh secret set APPLE_API_KEY_P8 -R Le-Trefle-2-0/Solar < ~/.appstoreconnect/AuthKey_7KPMQ3PNJ9.p8
   ```

5. Garder `developer-id.p12` et son mot de passe en lieu sûr (gestionnaire de mots de passe), puis supprimer
   `developer-id.key` : le `.p12` le contient.

Sans ces secrets, le workflow construit quand même l'application Mac, non signée : il faut alors faire clic droit
→ *Ouvrir* au premier lancement (ou *Réglages Système* → *Confidentialité et sécurité* → *Ouvrir quand même*).

## Mises à jour automatiques

L'application se met à jour seule depuis les releases GitHub (`src-tauri/src/updater.rs`) :

- **au démarrage** : une nouvelle version est téléchargée et installée tout de suite (sous Windows, l'installateur
  affiche sa progression puis rouvre Solar), sans droits d'administrateur ;
- **pendant qu'elle tourne** : vérification toutes les 3 heures, téléchargement en arrière-plan, mais jamais
  d'installation au milieu d'une écoute. Une notification prévient, et l'icône propose « Redémarrer pour mettre à
  jour » ; sinon, la version s'installe au démarrage suivant ;
- l'icône propose aussi « Rechercher une mise à jour » ;
- les versions de développement ne cherchent jamais de mise à jour.

Les mises à jour sont signées : l'application n'installe que ce qui est signé par la clé privée de Solar, dont la
moitié publique est dans `tauri.conf.json` (`plugins.updater.pubkey`). Le workflow *Desktop installers* signe
avec les secrets `TAURI_SIGNING_PRIVATE_KEY` (le contenu du fichier de clé) et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
(vide), puis publie `latest.json` sur la release. Sans ces secrets, les installateurs sont construits comme avant,
mais les applications installées ne voient pas la nouvelle version.

**La clé privée ne doit jamais être perdue** : sans elle, les applications installées ne peuvent plus être mises à
jour (il faudrait les réinstaller à la main). Gardez une copie du fichier hors de l'ordinateur.

Pour essayer en local une construction signée :

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw "$env:USERPROFILE\.tauri\solar-updater.key"; npm run build -w apps/desktop -- --config src-tauri/tauri.updater.conf.json
```

## Reste à faire avant la diffusion

- **Signature Windows** : sans signature, Windows affiche « Windows a protégé votre ordinateur » (« Informations
  complémentaires » puis « Exécuter quand même »). Piste gratuite : SignPath Foundation, pour les projets
  open source.
- **À vérifier sur un vrai appareil** : un appel vocal complet (micro) sur Windows et sur macOS, et la connexion
  par clé d'accès (passkey) sur macOS.
- Linux : plus tard.
