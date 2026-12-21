#!/usr/bin/env bash
# The review demo: a second Solar for App Store reviewers, on the same machine and the same release
# as the production, with its own database (solar_demo) and made-up data, at demo.letrefle.org
# (api., ws. and voice. alongside). Started only during a review, stopped otherwise.
#
#   sudo bash demo.sh setup [--domain demo.letrefle.org]   once: database, demo.env, routes, ports
#   demo.sh start     migrates and fills the demo, then starts it (pm2: demo-*)
#   demo.sh reset     the demo's data back to its starting point (signs the reviewers out: between reviews)
#   demo.sh stop      stops it and removes it from pm2: nothing left running
#   demo.sh status    whether it runs, and its reviewers' account
#
# As the account that runs Solar (solar), except setup. The reviewers sign in to the App Store app
# with review@demo.letrefle.org: the app reaches the demo for @demo.letrefle.org accounts.
# Nothing here touches the production's database: the demo's settings are in shared/demo.env, and
# the scripts refuse a database whose name does not contain "demo" (scripts/demo/demo-guard.ts).

set -Eeuo pipefail

SOLAR_HOME="${SOLAR_HOME:-$HOME/solar}"
CURRENT="$SOLAR_HOME/current"
SHARED="$SOLAR_HOME/shared"
DEMO_ENV="$SHARED/demo.env"
ECOSYSTEM="$CURRENT/scripts/deploy/ecosystem.demo.config.cjs"
PM2="${PM2:-pm2}"
NPX="${NPX:-npx}"

log() { printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { log "ERREUR : $*" >&2; exit 1; }

# The demo's settings, exported for the commands below (never the production's DATABASE_URL)
load_demo_env() {
    [ -f "$DEMO_ENV" ] || fail "$DEMO_ENV manque : lancez d'abord « sudo bash demo.sh setup »"
    set -a
    # shellcheck disable=SC1090
    . "$DEMO_ENV"
    set +a
    export SOLAR_DEMO=1
    local db; db=$(printf '%s' "$DATABASE_URL" | sed -E 's#^[a-z]+://[^/]*/([^/?]+).*#\1#')
    case "$db" in
        *demo*) ;;
        *) fail "DATABASE_URL de $DEMO_ENV vise la base « $db », pas une base de démo : rien n'est fait" ;;
    esac
}

running() { "$PM2" jlist 2>/dev/null | grep -q '"name":"demo-'; }

cmd_reset() {
    load_demo_env
    log "Migrations de la base de démo"
    (cd "$CURRENT" && "$NPX" prisma migrate deploy)
    log "Données de démonstration"
    (cd "$CURRENT" && "$NPX" tsx scripts/demo/seed-demo.ts)
}

cmd_start() {
    [ -f "$ECOSYSTEM" ] || fail "$ECOSYSTEM manque : déployez une version qui contient la démo"
    cmd_reset
    log "Démarrage (pm2 : demo-*)"
    "$PM2" startOrReload "$ECOSYSTEM" --update-env > /dev/null
    log "La démo tourne : https://${DEMO_DOMAIN:-demo.letrefle.org} (compte des validateurs : demo.sh status)"
}

cmd_stop() {
    "$PM2" delete "/^demo-/" > /dev/null 2>&1 || true
    "$PM2" save > /dev/null 2>&1 || true
    log "Démo arrêtée et retirée de pm2"
}

cmd_status() {
    if running; then log "La démo tourne"; "$PM2" ls | grep -E "demo-|name" || true; else log "La démo est arrêtée"; fi
    if [ -f "$DEMO_ENV" ]; then
        load_demo_env
        log "Compte des validateurs : ${DEMO_REVIEW_EMAIL:-review@${DEMO_DOMAIN:-demo.letrefle.org}}"
        log "Mot de passe : DEMO_REVIEW_PASSWORD dans $DEMO_ENV"
    fi
}

# Called by solar-deploy once a new release is in service: the demo, if it runs, follows it
cmd_after_deploy() {
    running || exit 0
    log "La démo tourne : migrée et relancée avec la nouvelle version"
    load_demo_env
    (cd "$CURRENT" && "$NPX" prisma migrate deploy) || { log "Migrations de la démo en échec : démo arrêtée"; cmd_stop; exit 0; }
    "$PM2" startOrReload "$ECOSYSTEM" --update-env > /dev/null || true
}

secret() { openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48; }

cmd_setup() {
    [ "$(id -u)" = 0 ] || fail "setup se lance avec sudo"
    local domain="demo.letrefle.org" user="${SOLAR_USER:-solar}"
    while [ $# -gt 0 ]; do
        case "$1" in
            --domain) domain="$2"; shift 2 ;;
            --user) user="$2"; shift 2 ;;
            *) fail "option inconnue : $1" ;;
        esac
    done
    local home; home=$(getent passwd "$user" | cut -d: -f6)
    [ -n "$home" ] || fail "compte $user introuvable (--user)"
    SOLAR_HOME="$home/solar"; SHARED="$SOLAR_HOME/shared"; DEMO_ENV="$SHARED/demo.env"
    [ -f "$SHARED/.env" ] || fail "$SHARED/.env manque : Solar n'est pas installé pour $user"

    # The production's database URL, with the demo's database in its place
    local prod_url demo_url db_user
    prod_url=$(grep -E '^DATABASE_URL=' "$SHARED/.env" | head -1 | cut -d= -f2- | tr -d '"'"'")
    demo_url=$(printf '%s' "$prod_url" | sed -E 's#/[^/?]+(\?|$)#/solar_demo\1#')
    db_user=$(printf '%s' "$prod_url" | sed -E 's#^[a-z]+://([^:@]+).*#\1#')

    if [ -f "$DEMO_ENV" ]; then
        log "$DEMO_ENV déjà là : gardé"
    else
        install -o "$user" -g "$user" -m 0600 /dev/null "$DEMO_ENV"
        cat > "$DEMO_ENV" <<EOF
# The review demo's settings (scripts/deploy/demo.sh). Its own database and secrets.
DEMO_DOMAIN=$domain
DATABASE_URL="$demo_url"
DEMO_REVIEW_EMAIL=review@$domain
DEMO_REVIEW_PASSWORD=$(secret | cut -c1-20)
BETTER_AUTH_SECRET=$(secret)
INTERNAL_API_SECRET=$(secret)
WS_GUEST_SECRET=$(secret)
WS_BROADCAST_SECRET=$(secret)
STORAGE_SECRET=$(secret)
DISCORD_ID_HASH_SECRET=$(secret)
EOF
        log "$DEMO_ENV écrit, avec des secrets neufs"
    fi

    if command -v mysql > /dev/null && mysql -e "SELECT 1" > /dev/null 2>&1; then
        mysql -e "CREATE DATABASE IF NOT EXISTS solar_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON solar_demo.* TO '$db_user'@'localhost'; GRANT ALL PRIVILEGES ON solar_demo.* TO '$db_user'@'127.0.0.1'; FLUSH PRIVILEGES;" 2>/dev/null \
            || mysql -e "CREATE DATABASE IF NOT EXISTS solar_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON solar_demo.* TO '$db_user'@'%'; FLUSH PRIVILEGES;"
        log "Base solar_demo prête pour $db_user"
    else
        log "MySQL ne répond pas en root ici : créez la base vous-même :"
        echo "  CREATE DATABASE solar_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
        echo "  GRANT ALL PRIVILEGES ON solar_demo.* TO '$db_user'@'<hôte>';"
    fi

    local routes
    routes=$(cat <<EOF
# Written by Solar's demo.sh: the review demo, on this machine (started only during a review)
http:
  middlewares:
    solar-demo-noindex:
      headers:
        customResponseHeaders: {X-Robots-Tag: "noindex, nofollow"}
  routers:
    demo-web: {rule: "Host(\`$domain\`)", entryPoints: [websecure], service: demo-web, middlewares: [solar-demo-noindex], tls: {certResolver: letsencrypt}}
    demo-api: {rule: "Host(\`api.$domain\`)", entryPoints: [websecure], service: demo-api, middlewares: [solar-demo-noindex], tls: {certResolver: letsencrypt}}
    demo-ws: {rule: "Host(\`ws.$domain\`)", entryPoints: [websecure], service: demo-ws, tls: {certResolver: letsencrypt}}
    demo-voice: {rule: "Host(\`voice.$domain\`)", entryPoints: [websecure], service: demo-voice, tls: {certResolver: letsencrypt}}
  services:
    demo-web: {loadBalancer: {servers: [{url: "http://127.0.0.1:3100"}]}}
    demo-api: {loadBalancer: {servers: [{url: "http://127.0.0.1:3101"}]}}
    demo-ws: {loadBalancer: {servers: [{url: "http://127.0.0.1:3102"}]}}
    demo-voice: {loadBalancer: {servers: [{url: "http://127.0.0.1:3103"}]}}
EOF
)
    if [ -d /etc/traefik/dynamic ]; then
        printf '%s\n' "$routes" > /etc/traefik/dynamic/solar-demo.yml
        chown traefik:traefik /etc/traefik/dynamic/solar-demo.yml 2>/dev/null || true
        log "Routes Traefik : /etc/traefik/dynamic/solar-demo.yml"
    else
        log "Pas de Traefik ici : à reporter dans votre proxy (HTTPS vers ces ports) :"
        printf '%s\n' "$routes"
    fi

    if command -v ufw > /dev/null && ufw status | grep -q "Status: active"; then
        ufw allow 40101:40150/udp > /dev/null; ufw allow 40101:40150/tcp > /dev/null
        log "Pare-feu : ports audio 40101-40150 ouverts"
    fi

    # The command, for the solar account: always the script of the release in service
    install -d -o "$user" -g "$user" "$SOLAR_HOME/bin"
    printf '#!/usr/bin/env bash\nexec bash "%s/current/scripts/deploy/demo.sh" "$@"\n' "$SOLAR_HOME" > "$SOLAR_HOME/bin/solar-demo"
    chmod 0755 "$SOLAR_HOME/bin/solar-demo"; chown "$user:" "$SOLAR_HOME/bin/solar-demo"
    log "Prêt. DNS : $domain, api.$domain, ws.$domain et voice.$domain vers ce serveur."
    log "Puis, en tant que $user : solar-demo start"
}

case "${1:-}" in
    setup) shift; cmd_setup "$@" ;;
    start) cmd_start ;;
    stop) cmd_stop ;;
    reset) cmd_reset ;;
    status) cmd_status ;;
    after-deploy) cmd_after_deploy ;;
    *) echo "Usage : demo.sh setup [--domain D] [--user U] | start | stop | reset | status"; exit 1 ;;
esac
