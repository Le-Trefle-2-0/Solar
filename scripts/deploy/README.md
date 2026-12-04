# Serveur : installation et déploiement

Trois fichiers :

- [`install.sh`](install.sh) installe un serveur Ubuntu (22.04 ou 24.04) de zéro : Node.js et pm2, MySQL, Traefik
  (HTTPS avec Let's Encrypt), Solar sous pm2 (relancé au démarrage du serveur), la configuration avec ses secrets,
  la commande `solar-deploy`, la clé de déploiement pour GitHub, puis un premier déploiement ;
- [`solar-deploy.sh`](solar-deploy.sh), installé sur le serveur sous le nom `solar-deploy`, met une version en
  service ;
- [`ecosystem.config.cjs`](ecosystem.config.cjs), les services pour pm2.

Le workflow [`deploy.yml`](../../.github/workflows/deploy.yml) appelle `solar-deploy` à chaque fusion dans `stable`.

## Comment se passe un déploiement

```
~/solar/
  releases/20261201-143000-a1b2c3d/   une version par dossier (les 3 dernières sont gardées)
  current -> releases/…               la version en service : pm2 passe par ce lien
  shared/.env                         la configuration, copiée dans chaque version
  repo/                               copie du dépôt, mise à jour à chaque déploiement
```

1. La nouvelle version est installée et construite **à côté** de celle en service, qui continue de tourner :
   `npm ci`, `npm run build:all`. Si une étape échoue, son dossier est supprimé et rien ne change pour les
   utilisateurs.
2. Les services s'arrêtent : Traefik affiche la **page de maintenance**.
3. Les migrations de la base. Si elles échouent, la version précédente repart.
4. Le lien `current` bascule et pm2 démarre les services. Le site revient dès que l'API (`/health`) et le site
   répondent. Sinon, dans les 2 minutes, la version précédente revient ; si elle ne répond pas non plus, les
   services restent arrêtés et la page de maintenance reste affichée. Le workflow GitHub passe alors au rouge.

Seules les étapes 2 à 4 coupent le site : en général moins d'une minute, migrations comprises.

Une version déjà construite et encore gardée (après un retour en arrière) revient en service sans être
reconstruite.

Les migrations ne vont que dans un sens : un retour en arrière remet le code, pas la base. Tant qu'une migration ne
fait qu'ajouter (tables, colonnes), l'ancienne version fonctionne avec la base plus récente.

## La clé de GitHub

`install.sh` crée une clé que le serveur n'accepte que pour lancer `solar-deploy` (`command=` et `restrict` dans
`~/.ssh/authorized_keys`), et `solar-deploy` n'accepte que `deploy <commit>`, `rollback` et `status`. Même volée,
elle ne permet ni d'ouvrir un terminal, ni de lire un fichier, ni de déployer autre chose que le dépôt.

Secrets du dépôt GitHub (*Settings* → *Secrets and variables* → *Actions*), affichés à la fin de `install.sh` :

| Secret | Valeur |
|---|---|
| `DEPLOY_HOST` | l'adresse IP du serveur |
| `DEPLOY_USER` | le compte qui fait tourner Solar |
| `DEPLOY_SSH_KEY` | la clé privée créée par `install.sh` (`/root/solar-github-deploy-key`, à supprimer ensuite) |
| `DEPLOY_KNOWN_HOSTS` | `<IP> ssh-ed25519 AAAA…` : la clé du serveur, pour que GitHub vérifie à qui il parle |

## Un nouveau serveur

1. Un serveur Ubuntu, et quatre enregistrements DNS A vers son adresse : `exemple.org`, `api.exemple.org`,
   `ws.exemple.org`, `voice.exemple.org`.
2. Le pare-feu de l'hébergeur, en entrée : 22, 80 et 443 en TCP ; 40000-40100 en UDP et TCP (le vocal).
3. Sur le serveur :

   ```bash
   curl -fsSL https://raw.githubusercontent.com/Le-Trefle-2-0/Solar/stable/scripts/deploy/install.sh \
     | sudo bash -s -- --domain exemple.org --email admin@exemple.org
   ```

4. Les secrets GitHub ci-dessus, puis le premier compte (le propriétaire) sur `https://exemple.org/auth/sign-up`.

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

Rien : chaque fusion dans `stable` est déployée. Sinon, *Actions* → *Deploy* → *Run workflow* (déployer un commit
ou une branche, revenir en arrière, voir l'état), ou sur le serveur, avec le compte de Solar :

```bash
solar-deploy status              # la version en service, celles gardées, pm2
solar-deploy deploy              # la dernière version de stable
solar-deploy deploy a1b2c3d      # un commit précis (ou une branche)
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
