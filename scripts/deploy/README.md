# Serveur : installation et déploiement

Trois fichiers :

- [`install.sh`](install.sh) installe un serveur Ubuntu (22.04 ou 24.04) de zéro : Node.js et pm2, MySQL, Traefik
  (HTTPS avec Let's Encrypt), Solar sous pm2 (relancé au démarrage du serveur), la configuration avec ses secrets,
  la commande `solar-deploy`, la clé de déploiement pour GitHub, puis un premier déploiement ;
- [`solar-deploy.sh`](solar-deploy.sh), installé sur le serveur sous le nom `solar-deploy`, met une version en
  service ;
- [`ecosystem.config.cjs`](ecosystem.config.cjs), les services pour pm2.

Le workflow [`deploy.yml`](../../.github/workflows/deploy.yml) compile Solar sur GitHub à chaque fusion dans `stable`,
puis appelle `solar-deploy` : le serveur ne compile plus, il installe.

## Comment se passe un déploiement

```
~/solar/
  releases/20261201-143000-a1b2c3d/   une version par dossier (les 3 dernières sont gardées)
  current -> releases/…               la version en service : pm2 passe par ce lien
  shared/.env                         la configuration, copiée dans chaque version
  repo/                               copie du dépôt, mise à jour à chaque déploiement
```

1. La nouvelle version est installée **à côté** de celle en service, qui continue de tourner : `npm ci`, puis le
   build fait par GitHub (voir plus bas), ou `npm run build:all` sur le serveur s'il compile lui-même. Si une étape
   échoue, son dossier est supprimé et rien ne change pour les utilisateurs.
2. Les services s'arrêtent : Traefik affiche la **page de maintenance**.
3. Les migrations de la base. Si elles échouent, la version précédente repart.
4. Le lien `current` bascule et pm2 démarre les services. Le site revient dès que l'API (`/health`) et le site
   répondent. Sinon, dans les 2 minutes, la version précédente revient ; si elle ne répond pas non plus, les
   services restent arrêtés et la page de maintenance reste affichée. Le workflow GitHub passe alors au rouge.

Seules les étapes 2 à 4 coupent le site : en général moins d'une minute, migrations comprises.

Une version déjà construite et encore gardée (après un retour en arrière) revient en service sans être
reconstruite.

## Le build fait par GitHub

Compiler le site (Next.js) demande 2 à 4 Go de mémoire pendant quelques minutes : c'est le moment le plus lourd pour
le serveur, à côté des services en marche. GitHub le fait à sa place (job « Build » de `deploy.yml`, gratuit et sans
quota pour un dépôt public) :

1. GitHub compile tous les services avec les valeurs publiques du site, puis en fait une archive (le code compilé des
   services et `apps/web/.next`), gardée 7 jours comme artefact du run.
2. Il demande au serveur `deploy-build <commit> <run>`, avec le jeton du run (valable le temps du run, en lecture
   seule) sur l'entrée, jamais dans la commande.
3. Le serveur télécharge lui-même l'archive chez GitHub, et la refuse si :
   - le run n'est pas un run de `deploy.yml` de ce dépôt (un fork, un autre workflow) ;
   - l'archive n'est pas exactement celle que GitHub a enregistrée (son empreinte SHA-256) ;
   - elle n'est pas celle de ce commit ;
   - un lien de `.next` ne mène nulle part sur le serveur ;
   - elle a été compilée avec d'autres `NEXT_PUBLIC_*` que ceux de `shared/.env`.

   Refusée, rien ne change : la version en service continue, le workflow passe au rouge.

Les valeurs publiques du site sont lues au moment de compiler. GitHub les prend dans une **variable** du dépôt
(*Settings* → *Secrets and variables* → *Actions* → onglet *Variables*), `PRODUCTION_PUBLIC_ENV` : toutes les lignes
`NEXT_PUBLIC_…=` du `shared/.env` du serveur, copiées telles quelles. Pour les afficher, sur le serveur :

```bash
grep '^NEXT_PUBLIC_' ~/solar/shared/.env
```

Ce ne sont pas des secrets (le navigateur les reçoit), mais aucune autre ligne du `.env` ne doit y aller. Après un
changement d'une valeur `NEXT_PUBLIC_*`, changez-la aux deux endroits, puis `FORCE=1 solar-deploy deploy` sur le
serveur (la version en service est recompilée sur place), ou attendez la prochaine fusion.

Si le build de GitHub échoue ou n'est pas disponible : *Actions* → *Deploy* → *Run workflow* → `deploy-on-server`,
et le serveur compile lui-même, comme avant. Le premier déploiement après l'arrivée de ce workflow compile aussi sur
le serveur : le `solar-deploy` installé ne connaît pas encore `deploy-build`, et se met à jour à cette occasion.

Les migrations ne vont que dans un sens : un retour en arrière remet le code, pas la base. Tant qu'une migration ne
fait qu'ajouter (tables, colonnes), l'ancienne version fonctionne avec la base plus récente.

## La clé de GitHub

`install.sh` crée une clé que le serveur n'accepte que pour lancer `solar-deploy` (`command=` et `restrict` dans
`~/.ssh/authorized_keys`), et `solar-deploy` n'accepte que `deploy <commit>`, `deploy-build <commit> <run>`,
`rollback` et `status`. Même volée, elle ne permet ni d'ouvrir un terminal, ni de lire un fichier, ni de déployer
autre chose que le dépôt : avec `deploy-build`, le serveur ne reçoit aucun fichier, il télécharge ce que le workflow
`deploy.yml` du dépôt a compilé, et seulement cela.

Secrets du dépôt GitHub (*Settings* → *Secrets and variables* → *Actions*), affichés à la fin de `install.sh` :

| Secret | Valeur |
|---|---|
| `DEPLOY_HOST` | l'adresse IP du serveur |
| `DEPLOY_USER` | le compte qui fait tourner Solar |
| `DEPLOY_SSH_KEY` | la clé privée créée par `install.sh` (`/root/solar-github-deploy-key`, à supprimer ensuite) |
| `DEPLOY_KNOWN_HOSTS` | `<IP> ssh-ed25519 AAAA…` : la clé du serveur, pour que GitHub vérifie à qui il parle |

Et une variable (onglet *Variables*) : `PRODUCTION_PUBLIC_ENV`, les lignes `NEXT_PUBLIC_…=` de `shared/.env` (voir
« Le build fait par GitHub »).

## Un nouveau serveur

1. Un serveur Ubuntu, et quatre enregistrements DNS A vers son adresse : `exemple.org`, `api.exemple.org`,
   `ws.exemple.org`, `voice.exemple.org`.
2. Le pare-feu de l'hébergeur, en entrée : 22, 80 et 443 en TCP ; 40000-40100 en UDP et TCP (le vocal).
3. Sur le serveur :

   ```bash
   curl -fsSL https://raw.githubusercontent.com/Le-Trefle-2-0/Solar/stable/scripts/deploy/install.sh \
     | sudo bash -s -- --domain exemple.org --email admin@exemple.org
   ```

4. Les secrets GitHub ci-dessus, puis le premier compte (le propriétaire), sur le serveur : `sudo -u solar bash -c 'cd ~solar/solar/current && npm run setup:admin'` (l'inscription par le site reste fermée).

`install.sh --help` liste les options. Le relancer ne casse rien : ce qui existe est gardé, le `.env` n'est jamais
réécrit.

## Le serveur actuel (letrefle.org)

Il garde son Traefik, sa base et son `.env` ; seuls l'emplacement des fichiers et pm2 changent. Une fois ce dossier
fusionné dans `stable`, en SSH sur le serveur :

```bash
curl -fsSL -o /tmp/install.sh https://raw.githubusercontent.com/Le-Trefle-2-0/Solar/stable/scripts/deploy/install.sh
sudo bash /tmp/install.sh --user azureuser --no-traefik --no-mysql --env-file /home/azureuser/Solar/.env --yes
```

- Solar s'installe dans `/home/azureuser/solar` (minuscule) ; l'ancien dossier `~/Solar` n'est plus utilisé, mais
  n'est pas supprimé (à faire plus tard, une fois tout vérifié).
- Le premier déploiement remplace les services pm2 de l'ancien dossier par ceux du nouveau : une coupure de quelques
  secondes, comme un redémarrage.
- Traefik continue d'envoyer vers les mêmes ports (3000 à 3003) : rien à y changer.
- Le fichier `ecosystem.config.cjs` de l'ancien dossier n'est plus utilisé ; celui du dépôt le remplace.

## Au quotidien

Rien : chaque fusion dans `stable` est compilée par GitHub et déployée. Sinon, *Actions* → *Deploy* → *Run workflow*
(déployer un commit ou une branche, compilé par GitHub ou sur le serveur, revenir en arrière, voir l'état), ou sur le
serveur, avec le compte de Solar :

```bash
solar-deploy status              # la version en service, celles gardées, pm2
solar-deploy deploy              # la dernière version de stable, compilée sur le serveur
solar-deploy deploy a1b2c3d      # un commit précis (ou une branche), compilé sur le serveur
solar-deploy rollback            # la version précédente
FORCE=1 solar-deploy deploy      # reconstruire la même version (après un changement de NEXT_PUBLIC_* dans le .env)
pm2 logs --lines 100             # les journaux des services
```

### Les journaux

pm2 garde un fichier par service dans `~/.pm2/logs` (`solar-api-out.log`, `solar-api-error.log`…), tournés par
pm2-logrotate. L'API et le stockage écrivent une ligne JSON par requête ; les requêtes de routine (le bot et le
serveur temps réel qui vérifient, les rafraîchissements du site, les `OPTIONS`, `/health`) n'y figurent que si
elles échouent ou sont lentes (plus d'une seconde). Pour les lire :

```bash
pm2 logs solar-api --raw | node ~/solar/current/scripts/logs/view.mjs                 # en direct, lisible
node ~/solar/current/scripts/logs/view.mjs --level warn ~/.pm2/logs/solar-api-out.log  # avertissements et erreurs
```

Pour tout voir, routine comprise : `LOG_LEVEL=debug` dans `~/solar/shared/.env`, puis `solar-deploy reload-env`.

En local, `npm run dev:all` et `npm run start:all` lancent les services ensemble : à l'écran, une colonne par
service ; dans `logs/dev/` (ou `logs/start/`), un fichier par service et `all.log`, la session précédente gardée
en `.prev.log`. `-- --only api,web` n'en lance que certains, `-- --hide bot,ws` les lance sans les afficher.
`npm run logs -- logs/dev/api.log` relit un fichier.

La configuration se change dans `~/solar/shared/.env`, puis :

- `solar-deploy reload-env` : copiée dans la version en service, services relancés (secrets, adresses internes…) ;
- `FORCE=1 solar-deploy deploy` pour les `NEXT_PUBLIC_*`, que le site lit à la construction.

Tests du script, sans serveur (Linux ou WSL, et dans chaque pull request) : `bash scripts/deploy/test-deploy.sh`.

### New Relic

Les services envoient à New Relic leurs temps de réponse, leur débit, leurs erreurs et la durée de leurs appels
(base de données, Discord, Apple…) : des nombres et des noms de code, **jamais une donnée personnelle ou
médicale**. **En pause tant que `NEW_RELIC_LICENSE_KEY` est vide** : les services sont alors lancés comme
avant New Relic (le site par `npm run start`, sans rien charger avant eux).

Mise en route, une fois :

1. Un compte New Relic dans la **région européenne** (les données restent dans l'UE).
2. **High Security Mode** activé sur le compte (Administration → paramètres du compte). Sans lui, New Relic
   refuse la connexion des services : c'est voulu, l'agent ne démarre que dans ce mode.
3. La clé de licence (« ingest – license », elle commence par `eu01x`) dans `~/solar/shared/.env` :
   `NEW_RELIC_LICENSE_KEY=…`, puis `FORCE=1 solar-deploy deploy` (pas `reload-env` : la façon de lancer les
   services change, pm2 doit les relancer de zéro ; de même pour remettre en pause en retirant la clé).
   Les services apparaissent sous « Solar API »,
   « Solar Site », « Solar WebSocket », « Solar Voice », « Solar Storage », « Solar Bot ».
4. Pour l'agent d'infrastructure (CPU, mémoire, disque du serveur, MySQL), s'il est installé : **pas de transfert
   des journaux** (`enable_process_metrics` oui, mais aucun bloc `logs`), ils contiennent des adresses IP et des
   chemins ; pour MySQL, un utilisateur en lecture seule sur `performance_schema`, sans accès aux tables de Solar.

Ce qui garantit que rien de personnel ne part (`scripts/newrelic/`) :

- `newrelic.cjs` : aucun attribut (ni URL, ni en-tête, ni paramètre, ni valeur), aucun message d'erreur, aucune
  trace de requête, aucune requête SQL, aucun journal, aucun événement personnalisé ; un appel sortant n'est nommé
  que par son hôte (les jetons des webhooks Discord et des appareils Apple restent ici).
- `preload.mjs`, chargé par pm2 avant chaque service quand la clé est là : seuls `NEW_RELIC_LICENSE_KEY` et `NEW_RELIC_APP_NAME` sont
  lus dans l'environnement (toute autre variable `NEW_RELIC_*` est ignorée), et l'agent ne démarre pas si un
  seul réglage diffère de la liste de `guard.cjs`.
- `guard.cjs`, devant la seule sortie de l'agent : chaque envoi revérifie les réglages, ne garde que les
  métriques, les événements de transaction et les erreurs, en ôte tout texte qui n'est pas un nom de code, et
  ignore ce que la réponse de New Relic voudrait rallumer.
- La preuve : `npm run newrelic:leak-check` fait passer de fausses données personnelles et médicales par tous les
  chemins (adresse, paramètres, en-têtes, corps, journaux, erreurs, appels sortants, API de New Relic), avec un
  environnement et un « New Relic » qui tentent de tout rallumer, et vérifie qu'aucune n'est dans ce qui partirait
  (`-- --show` affiche tout). Il tourne avec les tests des scripts, dans chaque pull request. Avec les réglages
  par défaut de New Relic, il trouve les noms, la maladie, l'adresse e-mail et le jeton.

Le code de Solar n'appelle pas l'API de New Relic (un test le vérifie) : un nom de transaction ou un attribut
ajouté à la main pourrait contenir ce qu'on lui donne.

## Page de statut (Statuspage)

Une page publique dit si Solar fonctionne (« est-ce que c'est moi ou c'est Solar ? »), annonce les maintenances et
garde l'historique des pannes (#346). Statuspage (Atlassian, offre gratuite) l'affiche ; ce qui la tient à jour
tourne **hors du serveur**, pour qu'une panne du serveur n'arrête pas la surveillance.

- **La surveillance** : le workflow GitHub *Page de statut* ([`.github/workflows/status.yml`](../../.github/workflows/status.yml),
  script [`scripts/status/check.mjs`](../status/check.mjs)) vérifie toutes les 5 minutes le site, l'API, le temps réel,
  le vocal, la base de données et le bot Discord (ces deux derniers par `GET /v1/status` de l'API, public, qui ne dit
  que `ok` ou non). Un échec passe le composant en « dégradé », un second de suite en « panne majeure » ; une
  vérification réussie le remet en « opérationnel ». GitHub ne lance les workflows programmés que depuis `stable`.
- **Les déploiements** : `solar-deploy` annonce une maintenance (composants « en maintenance ») juste avant d'arrêter
  les services, et la termine à la fin, que le déploiement réussisse ou non. Si Statuspage ne répond pas, le
  déploiement continue.
- **Les liens** : pied du site public (« État des services ») et menu du profil dans Solar (« État de Solar »), dès que
  `NEXT_PUBLIC_STATUS_URL` est défini.

### Mise en place (une fois)

1. Créer la page sur [statuspage.io](https://www.atlassian.com/software/statuspage) (offre gratuite), avec les
   composants : Site, API, Temps réel, Vocal, Base de données, Bot Discord. Domaine `status.letrefle.org` : un CNAME
   vers l'adresse que donne Statuspage (*Your page › Domain*).
2. Dans Statuspage, *API info* : la clé de l'API et l'identifiant de la page ; l'identifiant de chaque composant est dans
   son adresse (*Components › modifier*).
3. GitHub (*Settings › Secrets and variables › Actions*) :
   - secret `STATUSPAGE_API_KEY` ;
   - variable `STATUSPAGE_PAGE_ID` ;
   - variable `STATUS_COMPONENTS`, par exemple
     `{"site":"…","api":"…","realtime":"…","voice":"…","database":"…","bot":"…"}` (un composant absent n'est pas
     vérifié) ;
   - au besoin `STATUS_SITE_URL`, `STATUS_API_URL`, `STATUS_WS_URL`, `STATUS_VOICE_URL` (par défaut `https://letrefle.org/`,
     `https://api.letrefle.org`, `https://ws.letrefle.org`, `https://voice.letrefle.org`).
4. Sur le serveur, dans `~/solar/deploy.conf` (jamais dans le dépôt) :
   ```sh
   STATUSPAGE_API_KEY="…"
   STATUSPAGE_PAGE_ID="…"
   STATUSPAGE_MAINTENANCE_COMPONENTS="<id site> <id API> <id temps réel> <id vocal>"
   ```
5. `NEXT_PUBLIC_STATUS_URL="https://status.letrefle.org"` dans `shared/.env` **et** dans la variable
   `PRODUCTION_PUBLIC_ENV` de GitHub (le site la lit à la compilation), puis un déploiement.

### Au quotidien

- **Un incident à la main** (une panne que la surveillance ne voit pas, un problème annoncé) : Statuspage › *Incidents ›
  Create incident*, en choisissant les composants touchés ; le mettre à jour puis le résoudre au même endroit. Les
  abonnés reçoivent un e-mail.
- **Une maintenance prévue** : *Maintenances › Schedule maintenance* ; pendant ce temps, la surveillance ne touche pas
  aux composants « en maintenance ».
- **Accès** : l'offre gratuite donne 2 comptes d'équipe Statuspage ; la clé de l'API ne sert qu'au workflow et au
  serveur. Une maintenance laissée ouverte (« maintenance à terminer à la main » dans le journal du déploiement) se
  termine dans *Maintenances*.

## GitHub : signalements, feuille de route et nouveautés

Solar suit le dépôt GitHub (public) pour trois choses :

- **Les signalements** : dans *Administration › Système › Problèmes signalés*, un signalement validé devient une
  issue (« Créer une issue », depuis un brouillon où l'on écrit soi-même : rien de ce qu'a écrit le membre, ni son nom,
  ni ses captures, ni ses journaux ne part sur GitHub), ou se lie à une issue existante. Toutes les 5 minutes, l'API relit
  les issues liées : le statut suit l'issue quand elle s'ouvre ou se ferme (fermée comme faite : « Résolu », corrigé dans
  la version de son jalon ; fermée comme non prévue : « Refusé / plus tard »), et le membre le voit dans *Paramètres ›
  Signaler un problème › Mes signalements*, avec une notification sur son téléphone quand le signalement est pris en
  compte puis corrigé.
- **La feuille de route** (`/app/feuille-de-route`, menu du profil) : une frise par version, comme les vues « Release »
  du projet GitHub (github.com/orgs/Le-Trefle-2-0/projects/1) : chaque fonctionnalité (issue parente) et ses tâches, une
  barre de leur *Start date* à leur *Target date*, colorée par leur *Status*, avec la date du jalon et aujourd'hui. Les
  versions sont les jalons (« Release 1.1.0 ») des issues du projet, à partir de celle en service. Sans accès au projet,
  la page montre les jalons ouverts avec leur avancement.
- **Les nouveautés** (`changelog/<version>.md`, voir `scripts/changelog.mjs`) : affichées une fois à chaque membre après
  la mise à jour, toutes dans `/app/nouveautes`, et en tête de la release sur GitHub. Le workflow Release crée le modèle
  en préparant la version ; la pull request vers stable est refusée tant qu'il n'est pas écrit
  (`scripts/release-check.mjs`, qui signale aussi les issues encore ouvertes dans le jalon de la version).

### Mise en place (une fois)

1. Un jeton GitHub à accès restreint (*Settings › Developer settings › Fine-grained tokens*), avec l'organisation
   `Le-Trefle-2-0` comme propriétaire : dépôt `Le-Trefle-2-0/Solar` seul avec *Issues : Read and write*, et dans les
   permissions de l'organisation *Projects : Read-only* (la frise ; l'API des projets demande un jeton même pour un
   projet public). Rien d'autre.
2. Dans `shared/.env` sur le serveur :
   ```
   GITHUB_ISSUES_TOKEN="github_pat_…"
   ```
   (`GITHUB_REPO="propriétaire/dépôt"` pour un autre dépôt que `Le-Trefle-2-0/Solar`, `GITHUB_PROJECT="organisation/numéro"`
   pour un autre projet que `Le-Trefle-2-0/1`, `GITHUB_PROJECT_TOKEN` pour lire le projet avec un autre jeton.) Sans
   jeton, le suivi des issues marche quand même (dans la limite de GitHub sans compte), la feuille de route montre les
   jalons au lieu de la frise, et « Créer une issue » reste grisé.
3. Dans le projet, une *Start date* et une *Target date* sur les tâches à placer sur la frise, et l'issue parente pour
   les grouper par fonctionnalité.
4. Les labels `signalement`, `bug` et `enhancement` sont mis par Solar ; `roadmap` ne sert qu'à la vue sans jeton.

## Démo pour la review App Store

Un deuxième Solar, **sur la même machine** et avec la même version que la production, mais avec sa propre
base (`solar_demo`) remplie de données inventées : une association fictive avec une permanence en cours,
des écoutes en attente et en cours, les discussions, le planning des semaines à venir et un historique. Les
validateurs d'Apple peuvent tout essayer (prendre une écoute, s'inscrire, supprimer le compte) sans
toucher aux vraies données.

- **Démarrée seulement pendant une review**, arrêtée sinon : rien ne tourne entre deux reviews.
- **Isolée** : sa base, ses secrets, ses ports (3100 à 3104, audio 40101-40150). E-mails, Discord, GitHub,
  paiements et monitoring y sont coupés. Les scripts refusent une base dont le nom ne contient pas « demo ».
- **L'app de l'App Store la rejoint toute seule** avec un compte en `@demo.letrefle.org` : l'app mémorise le
  serveur et redémarre en une seconde, puis termine la connexion (`apps/mobile/src/lib/server-switch.ts`).
  Avec un autre compte, elle revient à la production.
- Les processus s'appellent `demo-*` (pas `solar-*`) : un déploiement ne la démarre jamais. Si elle tourne,
  `solar-deploy` la migre et la relance avec la nouvelle version.

### Mise en place (une fois)

1. DNS : `demo.letrefle.org`, `api.demo.letrefle.org`, `ws.demo.letrefle.org` et `voice.demo.letrefle.org`
   vers le serveur (les mêmes enregistrements que `letrefle.org`).
2. Sur le serveur, depuis la version en service :

   ```bash
   sudo bash ~solar/solar/current/scripts/deploy/demo.sh setup --user solar
   ```

   Il crée la base `solar_demo` (pour l'utilisateur MySQL de la production), `shared/demo.env` (ses
   secrets, et le mot de passe du compte des validateurs), les routes Traefik
   (`/etc/traefik/dynamic/solar-demo.yml`, avec `X-Robots-Tag: noindex`), ouvre les ports audio et
   installe la commande `solar-demo`.

### Pour une review

```bash
solar-demo start     # base migrée et remplie, services démarrés
solar-demo status    # le compte des validateurs (le mot de passe est dans shared/demo.env)
solar-demo reset     # les données remises à zéro (déconnecte les validateurs : entre deux reviews)
solar-demo stop      # une fois la review finie : plus rien ne tourne
```

Le compte à donner dans App Store Connect : `review@demo.letrefle.org`, avec `DEMO_REVIEW_PASSWORD` de
`shared/demo.env` (un bénévole ordinaire, sans double authentification).
