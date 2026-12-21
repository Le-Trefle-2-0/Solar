# Bot Discord de Solar

Le bot (`apps/bot`) relie Discord à Solar. Il s'occupe des écoutes ouvertes sur Discord : les personnes écrivent au bot en messages privés ou dans l'Activité Discord, et les bénévoles leur répondent dans Solar. Il relaie aussi le salon des bénévoles quand le pont avec Discord est activé, et publie le message d'ouverture des permanences.

Il ne lit ni n'écrit la base de données. Tout passe par l'API de Solar, avec la clé de son compte bot, et par le service temps réel (`apps/ws`).

## Exploitation (#305)

### Déploiement

Le bot est un service pm2 comme les autres, nommé `solar-bot` dans `scripts/deploy/ecosystem.config.cjs`. `solar-deploy` le construit (`npm run build` → `dist/`) et le relance à chaque déploiement, depuis `$SOLAR_HOME/current/apps/bot`, avec le `.env` partagé. Voir [scripts/deploy/README.md](../../scripts/deploy/README.md).

### Le jeton Discord, un secret

- **Normalement :** on le saisit dans Solar, Configuration › Discord. L'API le garde chiffré avec `INTERNAL_API_SECRET` (`apps/api/src/lib/discordBotCredentials.ts`) et ne le renvoie plus jamais à l'interface. Le bot le demande au démarrage, puis toutes les 30 secondes, à `GET /v1/internal/bot/credentials`, authentifié par `INTERNAL_API_SECRET`. Il le lit donc sans qu'il soit écrit nulle part sur le serveur.
- **Si le jeton change dans Solar :** le bot s'arrête et repart avec le nouveau, sans redémarrage de pm2.
- **Avant cette configuration :** `DISCORD_TOKEN`, `DISCORD_GUILD_ID` et `SOLAR_API_KEY` dans le `.env` (droits 600, hors du dépôt). Ils ne servent que si Solar n'a rien d'enregistré.
- **Si `INTERNAL_API_SECRET` change :** le jeton enregistré n'est plus lisible. La page Discord le signale ; il faut le saisir à nouveau.
- **Jeton révoqué ou fuité :** régénérez-le dans le portail développeurs de Discord, puis saisissez-le dans Configuration › Discord. Discord ferme alors la session de l'ancien jeton (`Invalidated`). Le bot s'arrête, pm2 le relance, et il repart avec le nouveau.

### Redémarrage automatique

pm2 relance le bot s'il s'arrête : 2 secondes d'attente, 20 secondes de fonctionnement minimum, et pm2 abandonne après 15 échecs rapprochés (`common` dans `ecosystem.config.cjs`). Ce qui se passe ensuite :

- **Coupure avec Discord :** discord.js se reconnecte de lui-même.
- **Coupure avec le service temps réel :** socket.io se reconnecte de lui-même. À la reconnexion, le bot reprend les écoutes en cours (`GET /v1/bot/tickets/active`) et envoie les messages des bénévoles restés en attente.
- **Ce qui se perd :** rien. Un message des bénévoles reste « en attente » dans Solar tant que le bot ne l'a pas marqué remis (`relayed`) ou non remis (`undelivered`).

### Alerte en cas de déconnexion

1. Le bot dit à Solar, chaque minute et dès que cela change, s'il est connecté à Discord : `POST /v1/bot/health {discord: "ready" | "reconnecting", ping}`.
2. L'API garde le dernier état dans `settings.bot_health` (`apps/api/src/lib/botHealth.ts`) et vérifie chaque minute.
3. Un e-mail part dans deux cas, envoyé à ceux qui ont `settings.manage` et au propriétaire :
   - aucune nouvelle du bot depuis 3 minutes : il est arrêté, ou ne joint plus l'API ;
   - le bot est déconnecté de Discord depuis 3 minutes.
4. Un seul e-mail part par coupure, puis un autre quand le bot est rétabli.

La page Configuration › Discord affiche le même état : depuis quand le bot est connecté, sa latence, ou l'alerte en cours.

Un Solar dont le bot n'a jamais rien signalé n'alerte jamais : c'est le cas d'un bot pas encore configuré, ou d'un poste de développement.

### Au quotidien

```sh
pm2 status solar-bot
pm2 logs solar-bot --lines 200     # [bot] … : connexion, écoutes ouvertes et fermées, erreurs
pm2 restart solar-bot              # après 15 échecs, pm2 ne relance plus seul
```

Les journaux ne contiennent jamais le contenu des messages, seulement les références des écoutes. Le jeton n'y figure pas non plus.

**Le bot démarre mais ne lit pas le salon des bénévoles :** l'intent « Message Content » est désactivé dans le portail développeurs. Le journal le dit, et tout le reste fonctionne.

## Échanges avec Solar (#293)

### Routes de l'API

Les routes sont décrites dans `apps/api/src/routes/v1/botBridge.ts` et `volunteersBridge.ts`.

- Sauf mention contraire, le bot s'authentifie avec la clé API de son compte Solar (en-tête `token`, jamais dans l'adresse).
- L'API vérifie à chaque appel que c'est bien le compte bot (`requireBot`), et ne lui ouvre que les écoutes venues de Discord.

| Route | Rôle |
|---|---|
| `GET /v1/internal/bot/credentials` | Jeton Discord, serveur et clé API (avec `INTERNAL_API_SECRET`) |
| `GET /v1/bot/permanence` | Permanence ouverte ou non, prochaine ouverture, pause |
| `GET /v1/bot/settings` | Salons et message d'ouverture choisis dans Solar |
| `POST /v1/bot/settings/opening-message` | Le message d'ouverture que le bot vient de publier |
| `GET /v1/bot/tickets/active` | Écoutes Discord en cours (au démarrage et à la reconnexion) |
| `POST /v1/bot/tickets` | Ouvrir une écoute pour un compte Discord |
| `POST /v1/bot/tickets/:channelId/messages` | Message de la personne, avec ses images |
| `POST /v1/bot/tickets/:channelId/messages/:discordMessageId/edit` et `/delete` | La personne a modifié ou supprimé un de ses messages : Solar suit (jamais le message d'un bénévole) |
| `GET /v1/bot/tickets/:channelId/pending` | Messages des bénévoles à remettre |
| `POST /v1/bot/messages/:id/relayed` et `/undelivered` | Remis (avec l'id du message Discord) ou impossible à remettre |
| `POST /v1/bot/tickets/:channelId/reactions` | Réaction de la personne |
| `GET /v1/bot/messages/:id/reactions` | Réactions des bénévoles, à reproduire sur Discord |
| `POST /v1/bot/tickets/:channelId/close` | Fermeture demandée par la personne, ou retrait d'une écoute vide |
| `GET /v1/bot/volunteers-bridge` | Salon Discord relié au salon des bénévoles |
| `POST /v1/bot/volunteers/messages` | Message écrit dans ce salon Discord, avec ses images |
| `POST /v1/bot/volunteers/messages/:discordMessageId/edit` et `/delete` | Message de ce salon modifié ou supprimé sur Discord |
| `POST /v1/bot/health` | État de la connexion à Discord |

### Événements temps réel

Le bot se connecte à `apps/ws` avec son JWT, puis :

- **Il émet :**
  - `bot:checkin`, pour se signaler ;
  - `listen` / `leave` sur le salon de chaque écoute en cours ;
  - `typing`, quand la personne écrit.
- **Il écoute :**

| Événement | Ce que fait le bot |
|---|---|
| `message` | Remet les messages des bénévoles (il relit `pending` ; l'événement ne sert que de signal) |
| `typingIndicator` | Affiche « … écrit » en messages privés, au plus toutes les 8 secondes |
| `reactionAdd` / `reactionRemove` | Reproduit les réactions des bénévoles |
| `messageEdit` / `messageDelete` | Un bénévole a modifié ou supprimé un message déjà remis : le message privé suit |
| `ticketClosed` | Vide la conversation privée et prévient la personne |
| `discordActivityMode`, `discordActivityOpened` | Suivi de l'écoute dans l'Activité ou en messages privés |
| `voiceInvite` | Envoie le lien d'appel vocal |
| `botSettings`, `permanenceUpdate` | Relit les salons, ou l'état de la permanence |

### Ce qui est transmis sur la personne écoutée

- **Vers Solar :**
  - son identifiant Discord, à l'ouverture de l'écoute, pour la retrouver et lui répondre ;
  - le texte de ses messages, ses réactions, ses images, et le fait qu'elle écrit.
- **Jamais transmis :**
  - son pseudo, son avatar et ses serveurs ne sont ni envoyés ni stockés ;
  - les fichiers qui ne sont pas des images (PDF, vidéos, sons, autocollants animés) sont refusés, et la personne en est prévenue (« seules les images… »).
- **Les images :**
  - l'API les télécharge depuis les serveurs de Discord (uniquement `cdn.discordapp.com` et `media.discordapp.net`), car leurs adresses Discord expirent ;
  - elle les vérifie d'après leur contenu : JPEG, PNG, WebP ou GIF, 10 Mo au plus, 4 par message ;
  - elle les ré-encode, ce qui supprime le lieu, l'appareil et la date de prise de vue. Elle garde les GIF tels quels ;
  - elle les garde avec le message dans Solar, et les efface avec lui.
- **Un GIF du sélecteur de Discord** (un lien tenor.com) est transmis comme l'adresse du GIF lui-même, que Solar affiche.
- **Anonymat :**
  - l'identifiant Discord n'est lisible que pendant l'écoute ;
  - à la fermeture, l'API le remplace par une empreinte (HMAC avec `DISCORD_ID_HASH_SECRET`, `apps/api/src/lib/pseudonym.ts`). Elle ne permet que de reconnaître la même personne plus tard (règle des 30 jours, signalements), jamais de la retrouver sur Discord ;
  - la levée d'anonymat passe par Solar et n'est possible que pendant l'écoute.
- **Les bénévoles restent anonymes :** leurs messages arrivent signés « Bénévole écoutant », sans nom ni photo.
- **Côté Discord :** à la fermeture, le bot efface ses propres messages de la conversation privée. Discord ne garde aucun message de l'Activité.
- **Conservation dans Solar :**
  - la conversation, les images comprises, suit les règles de toutes les écoutes de Solar ;
  - les images envoyées puis retirées, ou dont le message a été supprimé, sont effacées dans l'heure ;
  - l'état du bot (`bot_health`) ne contient rien sur les personnes.

### Salon des bénévoles relié à Discord

- **De Discord vers Solar :**
  - le message arrive dans Solar avec le nom et l'avatar Discord de son auteur ;
  - si l'auteur a relié son compte Discord à Solar, le message est attribué à son compte Solar ;
  - les images sont copiées dans Solar, comme pour les écoutes. Les autres fichiers restent un lien.
- **De Solar vers Discord :**
  - le message est envoyé par un webhook, sous le pseudo Solar de son auteur, jamais son nom complet ;
  - les images sont envoyées comme fichiers ;
  - les GIF de Solar s'affichent d'eux-mêmes sur Discord.
