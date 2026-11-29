# Solar pour ordinateur (Windows et macOS)

Une application [Tauri 2](https://tauri.app) : une fenêtre sur l'application web Solar, plus ce qu'un onglet de
navigateur ne sait pas faire :

- **icône dans la zone de notification** (barre des menus sur macOS) : fermer la fenêtre laisse Solar tourner ;
- **notifications natives** quand la fenêtre est fermée, réduite ou derrière une autre : message dans une de mes
  écoutes, écoute qui m'est attribuée, permanence où je suis inscrit·e qui va commencer. Chaque bénévole choisit
  lesquelles dans *Paramètres → Notifications*. Elles ne montrent jamais le contenu d'une écoute ;
- **lancement au démarrage** de l'ordinateur, directement en arrière-plan (réglage dans le même onglet) ;
- **une seule instance**, taille et position de la fenêtre mémorisées ;
- **liens `solar://`** : `solar://app/ticket/<id>` ouvre cette écoute dans l'application ;
- les liens vers d'autres sites s'ouvrent dans le navigateur.

L'interface n'est pas embarquée : l'application charge le serveur Solar. Une mise en production du site
profite donc tout de suite à l'application, sans nouvelle version.

## Quel serveur ?

| Commande | Serveur chargé | Pour le changer |
|---|---|---|
| `npm run dev:desktop` | `http://localhost:3000` (le site lancé avec `npm run dev`) | `SOLAR_DEV_URL=http://localhost:3005` |
| `npm run build:desktop` | `https://solar.letrefle.org` | `SOLAR_URL=https://beta.example.org` |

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

```bash
npm run build:desktop
```

Les fichiers sont dans `apps/desktop/src-tauri/target/release/bundle/` : `nsis/*.exe` sur Windows, `dmg/*.dmg` et
`macos/Solar.app` sur macOS. Chaque système construit le sien.

Les icônes (`src-tauri/icons/`) viennent du logo du site ; pour les refaire : `npm run icons -w apps/desktop`.

## Reste à faire avant la diffusion

- **Signature macOS** : certificat « Developer ID Application » du compte développeur, puis notarisation
  (variables `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` au moment du build).
- **Signature Windows** : sans signature, Windows affiche « Windows a protégé votre ordinateur » (« Informations
  complémentaires » puis « Exécuter quand même »). Piste gratuite : SignPath Foundation, pour les projets
  open source.
- **Mises à jour automatiques** (`tauri-plugin-updater`, signées avec une clé propre à Solar) et construction
  dans GitHub Actions.
- **À vérifier sur un vrai appareil** : un appel vocal complet (micro) sur Windows et sur macOS, et la connexion
  par clé d'accès (passkey) sur macOS.
- Linux : plus tard.
