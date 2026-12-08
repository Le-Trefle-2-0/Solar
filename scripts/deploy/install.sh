#!/usr/bin/env bash
# Installs Solar on an Ubuntu server (22.04 or 24.04), from nothing:
#   Node.js and pm2, MySQL, Traefik (HTTPS certificates from Let's Encrypt), the Solar services
#   under pm2 (started with the server), the configuration with its secrets, the deploy command
#   solar-deploy, and the restricted key GitHub uses to deploy. Then a first deploy.
#
# New server, as root (or with sudo), for letrefle.org (api., ws. and voice. alongside):
#
#   curl -fsSL https://raw.githubusercontent.com/Le-Trefle-2-0/Solar/stable/scripts/deploy/install.sh \
#     | sudo bash -s -- --domain letrefle.org --email admin@example.org
#
# A server already running Solar (keeps its Traefik, its MySQL and its .env):
#
#   sudo bash install.sh --user azureuser --no-traefik --no-mysql --env-file /home/azureuser/Solar/.env
#
# Run again at will: what is already there is kept (an existing .env is never overwritten).
#
# Options:
#   --domain D        the site's domain (api.D, ws.D and voice.D for the other services)
#   --email E         for Let's Encrypt (certificate expiry notices)
#   --user U          the account that runs Solar (default: solar, created if missing)
#   --branch B        the branch deployed (default: stable)
#   --repo URL        the repository (default: Le-Trefle-2-0/Solar on GitHub)
#   --env-file F      copy this .env instead of writing a new one
#   --public-ip IP    the address browsers reach for voice (default: detected)
#   --no-traefik      Traefik is already set up (or another proxy)
#   --no-mysql        a database is already there (DATABASE_URL in the .env)
#   --no-deploy       everything but the first deploy
#   --yes             no questions: the options above, or the defaults

set -Eeuo pipefail

DOMAIN=""
EMAIL=""
SOLAR_USER="solar"
BRANCH="stable"
REPO_URL="https://github.com/Le-Trefle-2-0/Solar.git"
ENV_FILE=""
PUBLIC_IP=""
WITH_TRAEFIK=1
WITH_MYSQL=1
WITH_DEPLOY=1
ASSUME_YES=0
NODE_MAJOR=22
TRAEFIK_VERSION="${TRAEFIK_VERSION:-latest}"

while [ $# -gt 0 ]; do
    case "$1" in
        --domain) DOMAIN="$2"; shift 2 ;;
        --email) EMAIL="$2"; shift 2 ;;
        --user) SOLAR_USER="$2"; shift 2 ;;
        --branch) BRANCH="$2"; shift 2 ;;
        --repo) REPO_URL="$2"; shift 2 ;;
        --env-file) ENV_FILE="$2"; shift 2 ;;
        --public-ip) PUBLIC_IP="$2"; shift 2 ;;
        --no-traefik) WITH_TRAEFIK=0; shift ;;
        --no-mysql) WITH_MYSQL=0; shift ;;
        --no-deploy) WITH_DEPLOY=0; shift ;;
        --yes|-y) ASSUME_YES=1; shift ;;
        -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
        *) echo "Option inconnue : $1 (--help)"; exit 1 ;;
    esac
done

step() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
fail() { printf '\n\033[1;31mERREUR : %s\033[0m\n' "$*" >&2; exit 1; }
ask() {
    # ask VAR "Question" default
    local var="$1" question="$2" default="${3:-}" answer
    if [ -n "${!var}" ] || [ "$ASSUME_YES" = 1 ]; then
        [ -n "${!var}" ] || printf -v "$var" '%s' "$default"
        return
    fi
    read -r -p "$question${default:+ [$default]} : " answer < /dev/tty || true
    printf -v "$var" '%s' "${answer:-$default}"
}
secret() { openssl rand -hex 32; }

[ "$(id -u)" = 0 ] || fail "à lancer en root (sudo bash install.sh …)"
. /etc/os-release
[ "${ID:-}" = ubuntu ] || info "Système : ${PRETTY_NAME:-inconnu}. Prévu pour Ubuntu : on continue quand même."

# The configuration copied from elsewhere tells the domain already
if [ -n "$ENV_FILE" ]; then
    [ -f "$ENV_FILE" ] || fail "$ENV_FILE introuvable"
    if [ -z "$DOMAIN" ]; then
        DOMAIN=$(grep -E '^NEXT_PUBLIC_APP_URL=' "$ENV_FILE" | head -1 | sed -E 's#^[^=]+=["'"'"']?https?://([^/"'"'"']+).*#\1#')
    fi
fi
ask DOMAIN "Domaine du site (api., ws. et voice. à côté)" ""
[ -n "$DOMAIN" ] || fail "--domain est requis"
if [ "$WITH_TRAEFIK" = 1 ]; then
    ask EMAIL "E-mail pour Let's Encrypt (avis d'expiration des certificats)" ""
    [ -n "$EMAIL" ] || fail "--email est requis pour les certificats (ou --no-traefik)"
fi
HOME_DIR=$(getent passwd "$SOLAR_USER" | cut -d: -f6 || true)
HOME_DIR="${HOME_DIR:-/home/$SOLAR_USER}"
SOLAR_HOME="$HOME_DIR/solar"
as_user() { sudo -u "$SOLAR_USER" -H env SOLAR_HOME="$SOLAR_HOME" "$@"; }

step "Paquets du système"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
# build-essential and python3: the voice service compiles its media engine (mediasoup)
apt-get install -y -qq ca-certificates curl git openssl build-essential python3 python3-pip jq util-linux > /dev/null
info "ok"

step "Node.js $NODE_MAJOR et pm2"
if ! command -v node > /dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - > /dev/null
    apt-get install -y -qq nodejs > /dev/null
fi
command -v pm2 > /dev/null || npm install -g pm2 --silent > /dev/null
info "node $(node --version), pm2 $(pm2 --version)"

step "Compte $SOLAR_USER"
if ! id "$SOLAR_USER" > /dev/null 2>&1; then
    useradd --create-home --shell /bin/bash "$SOLAR_USER"
    info "créé"
else
    info "déjà là"
fi

PUBLIC_IP="${PUBLIC_IP:-$(curl -fsS --max-time 10 https://api.ipify.org || true)}"
ask PUBLIC_IP "Adresse IP publique du serveur (pour le vocal)" "$PUBLIC_IP"

DB_PASSWORD=""
if [ "$WITH_MYSQL" = 1 ]; then
    step "MySQL"
    apt-get install -y -qq mysql-server > /dev/null
    systemctl enable --now mysql > /dev/null
    if ! mysql -N -e "SELECT 1 FROM mysql.user WHERE user='solar' AND host='localhost'" | grep -q 1; then
        DB_PASSWORD=$(openssl rand -hex 24)
        mysql -e "CREATE DATABASE IF NOT EXISTS solar CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
                  CREATE USER 'solar'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
                  GRANT ALL PRIVILEGES ON solar.* TO 'solar'@'localhost';
                  FLUSH PRIVILEGES;"
        info "base « solar » et compte « solar » créés (MySQL n'écoute que sur cette machine)"
    else
        info "le compte « solar » existe déjà : son mot de passe est dans le .env"
    fi
fi

if [ "$WITH_TRAEFIK" = 1 ]; then
    step "Traefik (HTTPS)"
    if [ "$TRAEFIK_VERSION" = latest ]; then
        TRAEFIK_VERSION=$(curl -fsSL https://api.github.com/repos/traefik/traefik/releases/latest | jq -r .tag_name)
    fi
    arch=$(dpkg --print-architecture)
    if ! command -v traefik > /dev/null || ! traefik version 2>/dev/null | grep -q "${TRAEFIK_VERSION#v}"; then
        tmp=$(mktemp -d)
        base="https://github.com/traefik/traefik/releases/download/$TRAEFIK_VERSION"
        file="traefik_${TRAEFIK_VERSION}_linux_${arch}.tar.gz"
        curl -fsSL -o "$tmp/$file" "$base/$file"
        curl -fsSL -o "$tmp/checksums.txt" "$base/traefik_${TRAEFIK_VERSION}_checksums.txt"
        # Only the file Traefik published: its checksum must match
        (cd "$tmp" && grep " $file\$" checksums.txt | sha256sum -c --quiet -) || fail "Traefik : somme de contrôle incorrecte"
        tar -xzf "$tmp/$file" -C "$tmp" traefik
        install -m 0755 "$tmp/traefik" /usr/local/bin/traefik
        rm -rf "$tmp"
    fi
    id traefik > /dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin traefik
    install -d -o traefik -g traefik -m 0750 /etc/traefik /etc/traefik/dynamic /var/lib/traefik
    [ -f /var/lib/traefik/acme.json ] || install -o traefik -g traefik -m 0600 /dev/null /var/lib/traefik/acme.json

    cat > /etc/traefik/traefik.yml <<EOF
# Written by Solar's install.sh. The routes are in dynamic/solar.yml.
entryPoints:
  web:
    address: ":80"
    http:
      redirections:
        entryPoint:
          to: websecure
          scheme: https
  websecure:
    address: ":443"
certificatesResolvers:
  letsencrypt:
    acme:
      email: "$EMAIL"
      storage: /var/lib/traefik/acme.json
      httpChallenge:
        entryPoint: web
providers:
  file:
    directory: /etc/traefik/dynamic
    watch: true
log:
  level: WARN
accessLog: {}
EOF
    cat > /etc/traefik/dynamic/solar.yml <<EOF
# Written by Solar's install.sh: the site and its services, on this machine
http:
  routers:
    solar-web:
      rule: "Host(\`$DOMAIN\`)"
      entryPoints: [websecure]
      service: solar-web
      tls: {certResolver: letsencrypt}
    solar-api:
      rule: "Host(\`api.$DOMAIN\`)"
      entryPoints: [websecure]
      service: solar-api
      tls: {certResolver: letsencrypt}
    solar-ws:
      rule: "Host(\`ws.$DOMAIN\`)"
      entryPoints: [websecure]
      service: solar-ws
      tls: {certResolver: letsencrypt}
    solar-voice:
      rule: "Host(\`voice.$DOMAIN\`)"
      entryPoints: [websecure]
      service: solar-voice
      tls: {certResolver: letsencrypt}
  services:
    solar-web:
      loadBalancer: {servers: [{url: "http://127.0.0.1:3000"}]}
    solar-api:
      loadBalancer: {servers: [{url: "http://127.0.0.1:3001"}]}
    solar-ws:
      loadBalancer: {servers: [{url: "http://127.0.0.1:3002"}]}
    solar-voice:
      loadBalancer: {servers: [{url: "http://127.0.0.1:3003"}]}
EOF
    chown -R traefik:traefik /etc/traefik

    cat > /etc/systemd/system/traefik.service <<'EOF'
[Unit]
Description=Traefik (Solar)
After=network-online.target
Wants=network-online.target

[Service]
User=traefik
Group=traefik
ExecStart=/usr/local/bin/traefik --configFile=/etc/traefik/traefik.yml
Restart=on-failure
# Ports 80 and 443 without running as root
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/traefik
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable --now traefik > /dev/null
    systemctl restart traefik
    info "Traefik $TRAEFIK_VERSION : $DOMAIN, api.$DOMAIN, ws.$DOMAIN, voice.$DOMAIN"
fi

step "Dossiers et configuration"
install -d -o "$SOLAR_USER" -g "$SOLAR_USER" "$SOLAR_HOME" "$SOLAR_HOME/shared" "$SOLAR_HOME/releases" "$SOLAR_HOME/bin"
cat > "$SOLAR_HOME/deploy.conf" <<EOF
# Read by solar-deploy (written by install.sh)
REPO_URL="$REPO_URL"
BRANCH="$BRANCH"
KEEP=3
WEB_PORT=3000
API_PORT=3001
EOF
chown "$SOLAR_USER:" "$SOLAR_HOME/deploy.conf"

ENV_PATH="$SOLAR_HOME/shared/.env"
if [ -f "$ENV_PATH" ]; then
    info ".env déjà là : gardé tel quel"
elif [ -n "$ENV_FILE" ]; then
    install -o "$SOLAR_USER" -g "$SOLAR_USER" -m 0600 "$ENV_FILE" "$ENV_PATH"
    info ".env copié depuis $ENV_FILE"
else
    database_url="mysql://solar:${DB_PASSWORD}@127.0.0.1:3306/solar"
    [ -n "$DB_PASSWORD" ] || database_url="mysql://UTILISATEUR:MOT_DE_PASSE@127.0.0.1:3306/solar"
    install -o "$SOLAR_USER" -g "$SOLAR_USER" -m 0600 /dev/null "$ENV_PATH"
    cat > "$ENV_PATH" <<EOF
# Solar's configuration on this server (written by install.sh). After a change:
#   solar-deploy reload-env, or FORCE=1 solar-deploy deploy for NEXT_PUBLIC_* (read at build time)

NODE_ENV=production
DATABASE_URL="$database_url"

# Public addresses
NEXT_PUBLIC_APP_URL=https://$DOMAIN
BETTER_AUTH_URL=https://$DOMAIN
NEXT_PUBLIC_API_URL=https://api.$DOMAIN
NEXT_PUBLIC_WS_URL=https://ws.$DOMAIN
NEXT_PUBLIC_VOICE_URL=https://voice.$DOMAIN
API_CORS_ORIGIN=https://$DOMAIN
WS_CORS_ORIGIN=https://$DOMAIN
VOICE_CORS_ORIGIN=https://$DOMAIN

# Between the services, on this machine
INTERNAL_AUTH_URL=http://127.0.0.1:3000
API_BASE_URL=http://127.0.0.1:3001
WS_PORT=3002
WS_INTERNAL_URL=http://127.0.0.1:3002
VOICE_PORT=3003
VOICE_INTERNAL_URL=http://127.0.0.1:3003
STORAGE_PORT=3004
STORAGE_INTERNAL_URL=http://127.0.0.1:3004
# Behind Traefik, on this machine
TRUST_PROXY=loopback

# Secrets: generated here, never shared. DISCORD_ID_HASH_SECRET must never change afterwards.
BETTER_AUTH_SECRET=$(secret)
WS_GUEST_SECRET=$(secret)
INTERNAL_API_SECRET=$(secret)
DISCORD_ID_HASH_SECRET=$(secret)
WS_BROADCAST_SECRET=$(secret)
STORAGE_SECRET=$(secret)

# Voice: the address browsers reach, and the audio ports to open (UDP and TCP)
MEDIASOUP_ANNOUNCED_IP=$PUBLIC_IP
MEDIASOUP_MIN_PORT=40000
MEDIASOUP_MAX_PORT=40100

# To fill in (README.md, "Autres options"): e-mails, Discord sign-in, the iPhone app's Live Activity
RESEND_API_KEY=
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
# APNS_KEY_PATH=$HOME_DIR/AuthKey_XXXXXXXXXX.p8
# APNS_KEY_ID=
# APNS_TEAM_ID=

# Monitoring (scripts/deploy/README.md, « New Relic ») : la clé de licence d'un compte européen
# en High Security Mode. Vide : pas de monitoring.
NEW_RELIC_LICENSE_KEY=
EOF
    info ".env écrit, avec des secrets neufs : $ENV_PATH"
fi

step "Commande de déploiement"
[ -d "$SOLAR_HOME/repo" ] || as_user git clone --bare --quiet "$REPO_URL" "$SOLAR_HOME/repo"
as_user git -C "$SOLAR_HOME/repo" fetch --quiet origin "+refs/heads/*:refs/heads/*"
as_user git -C "$SOLAR_HOME/repo" show "$BRANCH:scripts/deploy/solar-deploy.sh" > "$SOLAR_HOME/bin/solar-deploy" \
    || fail "scripts/deploy/solar-deploy.sh absent de la branche $BRANCH"
chown "$SOLAR_USER:" "$SOLAR_HOME/bin/solar-deploy"
chmod 0755 "$SOLAR_HOME/bin/solar-deploy"
ln -sf "$SOLAR_HOME/bin/solar-deploy" /usr/local/bin/solar-deploy
# solar-deploy finds its folder when run by the account (SOLAR_HOME defaults to ~/solar)
info "solar-deploy deploy | rollback | status (en tant que $SOLAR_USER)"

step "pm2 au démarrage du serveur"
env PATH="$PATH" pm2 startup systemd -u "$SOLAR_USER" --hp "$HOME_DIR" > /dev/null
as_user pm2 install pm2-logrotate > /dev/null 2>&1 || true
info "les services repartent seuls après un redémarrage ; journaux tournants (pm2-logrotate)"

step "Clé de déploiement pour GitHub"
KEY_DIR="$HOME_DIR/.ssh"
install -d -o "$SOLAR_USER" -g "$SOLAR_USER" -m 0700 "$KEY_DIR"
touch "$KEY_DIR/authorized_keys"
chown "$SOLAR_USER:" "$KEY_DIR/authorized_keys"
chmod 0600 "$KEY_DIR/authorized_keys"
PRIVATE_KEY_FILE=""
if ! grep -q "solar-github-deploy" "$KEY_DIR/authorized_keys"; then
    tmp=$(mktemp -d)
    ssh-keygen -q -t ed25519 -N "" -C "solar-github-deploy" -f "$tmp/key"
    # The key may only run solar-deploy, which accepts deploy <commit>, rollback and status: no
    # shell, no forwarding, no terminal
    echo "command=\"$SOLAR_HOME/bin/solar-deploy ssh\",restrict $(cat "$tmp/key.pub")" >> "$KEY_DIR/authorized_keys"
    PRIVATE_KEY_FILE="/root/solar-github-deploy-key"
    install -m 0600 "$tmp/key" "$PRIVATE_KEY_FILE"
    rm -rf "$tmp"
    info "créée ; sa partie privée est dans $PRIVATE_KEY_FILE (pour GitHub, puis à supprimer)"
else
    info "déjà installée"
fi

if command -v ufw > /dev/null && ufw status | grep -q "Status: active"; then
    step "Pare-feu (ufw)"
    ufw allow 80/tcp > /dev/null; ufw allow 443/tcp > /dev/null
    ufw allow 40000:40100/udp > /dev/null; ufw allow 40000:40100/tcp > /dev/null
    info "80, 443 et 40000-40100 (UDP/TCP) ouverts"
fi

if [ "$WITH_DEPLOY" = 1 ]; then
    step "Premier déploiement (quelques minutes : dépendances, migrations, build)"
    as_user "$SOLAR_HOME/bin/solar-deploy" deploy || fail "le premier déploiement a échoué (voir ci-dessus) ; relancer : sudo -u $SOLAR_USER solar-deploy deploy"
fi

host_key=$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)
step "Terminé. Reste à faire :"
cat <<EOF

1. DNS : quatre enregistrements A vers $PUBLIC_IP
     $DOMAIN, api.$DOMAIN, ws.$DOMAIN, voice.$DOMAIN
   (Traefik obtient les certificats dès que les noms pointent ici.)

2. Pare-feu de l'hébergeur (Azure : groupe de sécurité réseau), en entrée :
     22, 80 et 443 en TCP ; 40000-40100 en UDP et TCP (le vocal)

3. Secrets GitHub du dépôt (Settings > Secrets and variables > Actions), pour le déploiement
   automatique à chaque fusion dans $BRANCH :
     DEPLOY_HOST         $PUBLIC_IP
     DEPLOY_USER         $SOLAR_USER
     DEPLOY_KNOWN_HOSTS  $PUBLIC_IP $host_key
     DEPLOY_SSH_KEY      le contenu de ${PRIVATE_KEY_FILE:-la clé créée lors d'une installation précédente}
   Puis supprimer le fichier : sudo rm ${PRIVATE_KEY_FILE:-/root/solar-github-deploy-key}

4. Le premier compte (le propriétaire), sur ce serveur :
     sudo -u $SOLAR_USER bash -c 'cd $SOLAR_HOME/current && npm run setup:admin'
   Les suivants arrivent par invitation (onglet Bénévoles). L'inscription par le site reste
   fermée, même avant ce premier compte.

Ensuite : solar-deploy status | deploy | rollback (en tant que $SOLAR_USER), journaux : pm2 logs
EOF
