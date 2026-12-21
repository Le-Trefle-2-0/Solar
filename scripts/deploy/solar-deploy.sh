#!/usr/bin/env bash
# Deploys Solar on a server prepared by install.sh, one release folder per version:
#
#   $SOLAR_HOME/                 (~/solar by default)
#     repo/                      a bare clone of the repository, fetched at each deploy
#     releases/<date>-<commit>/  one folder per version, built in place
#     current -> releases/…      the version in service (pm2 runs through this link)
#     shared/.env                the configuration, copied into every release
#     deploy.conf                REPO_URL, BRANCH, KEEP, ports (written by install.sh)
#
# 1. The new version is installed and built next to the one in service, which keeps running: a
#    failed install or build changes nothing. Built by GitHub (deploy-build), the server only installs
#    the dependencies and puts the build in place: see fetch_build.
# 2. The services stop: the proxy (Traefik) shows its maintenance page.
# 3. The migrations run. If they fail, the previous version starts again.
# 4. The link switches and pm2 starts the services. The site is back once the API and the site
#    answer; if they do not within HEALTH_TIMEOUT seconds, the previous version comes back, and if
#    it does not answer either, the maintenance page stays.
#
#   solar-deploy deploy [commit|branch]   the branch's latest commit by default, built here
#   solar-deploy deploy-build <commit> <run>
#                                         built by GitHub's Deploy workflow (run <run>); its token,
#                                         to download the build, on the first line of the input
#   solar-deploy rollback                 back to the previous release
#   solar-deploy status                   the release in service, the others, pm2
#   solar-deploy reload-env               after editing shared/.env (not NEXT_PUBLIC_*: those need
#                                         FORCE=1 solar-deploy deploy, the site reads them at build)
#   solar-deploy ssh                      for GitHub's deploy key (authorized_keys command=…):
#                                         runs only deploy, deploy-build, rollback or status
#
# Migrations only go forward: a rollback brings the code back, not the database.

set -Eeuo pipefail

SOLAR_HOME="${SOLAR_HOME:-$HOME/solar}"
export SOLAR_HOME
CONF="$SOLAR_HOME/deploy.conf"
# shellcheck source=/dev/null
[ -f "$CONF" ] && . "$CONF"

REPO_URL="${REPO_URL:-https://github.com/Le-Trefle-2-0/Solar.git}"
BRANCH="${BRANCH:-stable}"
KEEP="${KEEP:-3}"
WEB_PORT="${WEB_PORT:-3000}"
API_PORT="${API_PORT:-3001}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
# Replaceable for the tests (scripts/deploy/test-deploy.sh)
NPM="${NPM:-npm}"
NPX="${NPX:-npx}"
PM2="${PM2:-pm2}"
CURL="${CURL:-curl}"
UNZIP="${UNZIP:-python3 -m zipfile -e}"
# Where builds come from: GitHub's API, and the repository named by REPO_URL
GITHUB_API="${GITHUB_API:-https://api.github.com}"
GITHUB_REPO="${GITHUB_REPO:-$(printf '%s' "$REPO_URL" | sed -E 's#^(https://github\.com/|git@github\.com:)##; s#\.git$##')}"

REPO="$SOLAR_HOME/repo"
RELEASES="$SOLAR_HOME/releases"
CURRENT="$SOLAR_HOME/current"
SHARED="$SOLAR_HOME/shared"
LOCK="$SOLAR_HOME/.deploy.lock"

log() { printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { log "ERREUR : $*" >&2; exit 1; }
section() { printf '\n[%s] == %s\n' "$(date '+%H:%M:%S')" "$*"; }

# The releases, oldest first (their names start with the date)
releases() { find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort; }
current_release() { [ -L "$CURRENT" ] && basename "$(readlink "$CURRENT")" || true; }
release_commit() { cat "$RELEASES/$1/.solar-commit" 2>/dev/null || true; }

# The link changes in one step (rename): there is never a moment without "current"
switch_to() {
    ln -sfn "releases/$1" "$SOLAR_HOME/.current.tmp"
    mv -Tf "$SOLAR_HOME/.current.tmp" "$CURRENT"
}

# pm2 keeps the folder, the program and node's options a service was started with: services
# started otherwise (a first deploy over an older install, the site once run through npm, before
# New Relic's preload) are removed first, then everything starts or restarts from "current"
restart_services() {
    local ecosystem="$CURRENT/scripts/deploy/ecosystem.config.cjs"
    local stale
    stale=$("$PM2" jlist 2>/dev/null | node -e '
        const path = require("node:path");
        let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
            let list = []; try { list = JSON.parse(s); } catch {}
            const [current, ecosystem] = process.argv.slice(1);
            const wanted = new Map(require(ecosystem).apps.map((a) => [a.name, a]));
            for (const p of list) {
                if (!p.name?.startsWith("solar-")) continue;
                const env = p.pm2_env || {};
                const want = wanted.get(p.name);
                const elsewhere = !(env.pm_cwd || "").startsWith(current + "/");
                const otherProgram = want && path.basename(env.pm_exec_path || "") !== path.basename(want.script);
                const otherOptions = want && JSON.stringify(env.node_args || []) !== JSON.stringify(want.node_args || []);
                if (elsewhere || otherProgram || otherOptions) console.log(p.name);
            }
        });' "$CURRENT" "$ecosystem" || true)
    for name in $stale; do
        log "pm2 : $name lancé autrement (dossier, programme ou options), relancé depuis current"
        "$PM2" delete "$name" > /dev/null || true
    done
    "$PM2" startOrReload "$ecosystem" --update-env
    "$PM2" save > /dev/null
}

# Going back to a release: every service removed, then started again from "current" alone. A reload
# keeps what pm2 remembers of the version that failed (its node options, program, environment and
# restart count): 1.0.3 rolled back that way still loaded a file 1.0.2 does not have, and every
# service crashed.
restart_services_fresh() {
    local ecosystem="$CURRENT/scripts/deploy/ecosystem.config.cjs"
    log "pm2 : services supprimés puis relancés depuis $(current_release)"
    "$PM2" delete "/^solar-/" > /dev/null 2>&1 || true
    "$PM2" start "$ecosystem" --update-env
    "$PM2" save > /dev/null
}

# The API answers /health and the site answers its home page (any status below 400)
healthy() {
    "$CURL" -fsS --max-time 5 "http://127.0.0.1:$API_PORT/health" > /dev/null 2>&1 || return 1
    local code
    code=$("$CURL" -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$WEB_PORT/" 2>/dev/null || echo 000)
    [ "$code" -ge 200 ] && [ "$code" -lt 400 ]
}

wait_healthy() {
    local waited=0
    while [ "$waited" -lt "$HEALTH_TIMEOUT" ]; do
        if healthy; then return 0; fi
        sleep 3
        waited=$((waited + 3))
    done
    return 1
}

fetch() {
    if [ ! -d "$REPO" ]; then
        log "Clone de $REPO_URL"
        git clone --bare --quiet "$REPO_URL" "$REPO"
    fi
    git -C "$REPO" fetch --quiet --prune origin '+refs/heads/*:refs/heads/*'
}

prune() {
    local keep_current keep_previous count
    keep_current=$(current_release)
    keep_previous=$(previous_release)
    count=$(releases | wc -l)
    for release in $(releases); do
        [ "$count" -le "$KEEP" ] && break
        if [ "$release" != "$keep_current" ] && [ "$release" != "$keep_previous" ]; then
            log "Suppression de l'ancienne version $release"
            rm -rf "${RELEASES:?}/$release"
            count=$((count - 1))
        fi
    done
}

# The release in service before the current one (the rollback target)
previous_release() {
    local current found=""
    current=$(current_release)
    for release in $(releases); do
        [ "$release" = "$current" ] && break
        found="$release"
    done
    echo "$found"
}

# A GitHub API call with the run's token (a file, so that it never shows in the process list)
github() {
    "$CURL" -fsSL --max-time 300 -H "@$AUTH" -H "Accept: application/vnd.github+json" "$@"
}

# A step of fetch_build refused: said, then failed (the deploy's ERR trap removes the new folder)
refuse() { log "ERREUR : $*" >&2; return 1; }

# The build of a commit made by GitHub's Deploy workflow, run <run>, put in place in <dir>. Taken
# only from a run of that workflow in this repository (never a fork's), whatever asks: the deploy key
# can make the server install what this repository's workflow built, never send it files. The
# archive must be the one GitHub recorded (its digest), and built for this server's NEXT_PUBLIC_*
# values: the site reads them when it is built.
fetch_build() {
    local commit="$1" run="$2" dir="$3"
    local tmp="$dir/.solar-download"
    mkdir -p "$tmp"

    log "Run $run de $GITHUB_REPO"
    github "$GITHUB_API/repos/$GITHUB_REPO/actions/runs/$run" > "$tmp/run.json" \
        || refuse "run $run introuvable sur GitHub"
    github "$GITHUB_API/repos/$GITHUB_REPO/actions/runs/$run/artifacts?per_page=100" > "$tmp/artifacts.json" \
        || refuse "artefacts du run $run illisibles"
    local found
    found=$(node -e '
        const fs = require("node:fs");
        const [dir, repo, commit] = process.argv.slice(1);
        const run = JSON.parse(fs.readFileSync(dir + "/run.json", "utf8"));
        const list = JSON.parse(fs.readFileSync(dir + "/artifacts.json", "utf8")).artifacts || [];
        const no = (why) => { console.error(why); process.exit(1); };
        if (run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) no("run d’un autre dépôt");
        if (!/^\.github\/workflows\/deploy\.yml(@.*)?$/.test(run.path || "")) no("run d’un autre workflow que deploy.yml");
        if (!["push", "workflow_dispatch"].includes(run.event)) no("run déclenché par " + run.event);
        const artifact = list.find((a) => a.name === "solar-build-" + commit && !a.expired);
        if (!artifact) no("pas de build de " + commit + " dans ce run");
        if (!/^sha256:[0-9a-f]{64}$/.test(artifact.digest || "")) no("build sans empreinte");
        console.log(artifact.digest.slice(7) + " " + artifact.archive_download_url);
    ' "$tmp" "$GITHUB_REPO" "$commit") || refuse "build refusé"
    local digest="${found%% *}" url="${found#* }"
    [[ "$url" == "$GITHUB_API/repos/$GITHUB_REPO/actions/artifacts/"* ]] || refuse "adresse de téléchargement inattendue : $url"

    log "Téléchargement du build"
    github -o "$tmp/build.zip" "$url" || refuse "téléchargement du build"
    [ "$(sha256sum "$tmp/build.zip" | cut -d' ' -f1)" = "$digest" ] \
        || refuse "le build téléchargé n'est pas celui que GitHub a enregistré (empreinte)"
    $UNZIP "$tmp/build.zip" "$tmp/unzipped" || refuse "archive du build illisible"
    [ -f "$tmp/unzipped/solar-build.tar.gz" ] || refuse "archive du build incomplète"
    tar -xzf "$tmp/unzipped/solar-build.tar.gz" -C "$dir" --no-same-owner
    rm -rf "$tmp"

    [ "$(cat "$dir/.solar-build-commit" 2>/dev/null)" = "$commit" ] || refuse "le build n'est pas celui de $commit"
    # A link leading nowhere here (to GitHub's machine): the site would not start
    local broken
    broken=$(find "$dir/apps/web/.next" "$dir"/apps/*/dist -type l ! -exec test -e {} \; -print 2>/dev/null | head -5)
    [ -z "$broken" ] || refuse "liens cassés dans le build : $broken"
    check_public_env "$dir/.solar-public-env" "$SHARED/.env" \
        || refuse "le site a été compilé avec d'autres NEXT_PUBLIC_* que ceux de shared/.env : mettez à jour la variable PRODUCTION_PUBLIC_ENV de GitHub (ou FORCE=1 solar-deploy deploy pour compiler sur le serveur)"
    log "Build de GitHub en place"
}

# The NEXT_PUBLIC_* values of two env files, the same (those set by the site's next.config aside)
check_public_env() {
    node -e '
        const fs = require("node:fs");
        const own = new Set(["NEXT_PUBLIC_APP_VERSION", "NEXT_PUBLIC_COMMIT", "NEXT_PUBLIC_BUILD_TIME"]);
        const read = (file) => {
            const out = {};
            for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
                const m = raw.match(/^\s*(?:export\s+)?(NEXT_PUBLIC_[A-Z0-9_]+)\s*=\s*(.*)$/);
                if (!m || own.has(m[1])) continue;
                let v = m[2].trim();
                const q = v[0];
                if ((q === "\"" || q === "\u0027") && v.lastIndexOf(q) > 0) v = v.slice(1, v.lastIndexOf(q));
                else v = v.replace(/\s+#.*$/, "").trim();
                out[m[1]] = v;
            }
            return out;
        };
        const [built, here] = process.argv.slice(1).map(read);
        const keys = [...new Set([...Object.keys(built), ...Object.keys(here)])].sort();
        const differ = keys.filter((k) => built[k] !== here[k]);
        if (differ.length) { console.error("Différents : " + differ.join(", ")); process.exit(1); }
    ' "$1" "$2"
}

cmd_deploy() {
    local ref="${1:-$BRANCH}" run="${2:-}"
    exec 9> "$LOCK"
    flock -w 1800 9 || fail "un autre déploiement est en cours"

    section "Version à déployer"
    fetch
    local commit
    commit=$(git -C "$REPO" rev-parse --verify --quiet "$ref^{commit}") || fail "« $ref » introuvable dans le dépôt"
    # A build made by GitHub is for one commit, named in full
    [ -z "$run" ] || [ "$commit" = "$ref" ] || fail "deploy-build attend un commit complet"
    local current
    current=$(current_release)
    if [ -n "$current" ] && [ "$(release_commit "$current")" = "$commit" ] && [ "${FORCE:-0}" != 1 ]; then
        log "$commit est déjà en service ($current) : rien à faire (FORCE=1 pour reconstruire)"
        return 0
    fi
    local name="" dir
    log "$ref → $commit"
    # Already built and kept (a version rolled back from): back in service without rebuilding
    if [ "${FORCE:-0}" != 1 ]; then
        for release in $(releases); do
            if [ "$(release_commit "$release")" = "$commit" ] && [ -f "$RELEASES/$release/.solar-built" ]; then
                name="$release"
            fi
        done
    fi
    if [ -n "$name" ]; then
        log "Déjà construite : $name"
        activate "$name" "$current"
        return 0
    fi
    name="$(date '+%Y%m%d-%H%M%S')-${commit:0:7}"
    # Two deploys in the same second (a rebuild with FORCE=1): never the same folder
    [ -e "$RELEASES/$name" ] && name="$name-$$"
    dir="$RELEASES/$name"
    log "Dossier : $dir"

    mkdir -p "$dir"
    git -C "$REPO" archive --format=tar "$commit" | tar -x -C "$dir"
    echo "$commit" > "$dir/.solar-commit"
    # A copy, not a link: Next.js's build refuses links that lead out of the project
    # (apps/web/.env -> ../../.env -> outside), and fails the whole build
    install -m 0600 "$SHARED/.env" "$dir/.env"

    # Built while the version in service keeps running: a failure only removes the unfinished folder
    # (Once, from the script itself: the trap is inherited by the steps' subshells)
    trap '[ "$BASH_SUBSHELL" = 0 ] && { log "Échec du build : la version actuelle continue de tourner"; rm -rf "$dir"; }' ERR

    section "Dépendances"
    (cd "$dir" && SOLAR_COMMIT="$commit" "$NPM" ci --no-audit --no-fund)

    if [ -n "$run" ]; then
        section "Build (fait par GitHub)"
        fetch_build "$commit" "$run" "$dir"
    else
        section "Build"
        (cd "$dir" && SOLAR_COMMIT="$commit" "$NPM" run build:all)
    fi
    trap - ERR
    touch "$dir/.solar-built"

    # From here the database changes: the services stop, and the proxy shows its maintenance page
    # until the new version answers (or the previous one is back)
    section "Maintenance : arrêt des services"
    status_maintenance_start
    stop_services
    trap '[ "$BASH_SUBSHELL" = 0 ] && { log "Échec des migrations : la version précédente repart"; rm -rf "$dir"; "$PM2" restart "/^solar-/" > /dev/null 2>&1 || true; }' ERR

    section "Migrations de la base"
    (cd "$dir" && "$NPX" prisma migrate deploy)
    trap - ERR

    activate "$name" "$current"
}

# The public status page (#346): a maintenance announced while the services are stopped, ended
# when the script stops, whatever happened (the monitoring then shows what is really up). Only
# with STATUSPAGE_API_KEY and STATUSPAGE_PAGE_ID in deploy.conf, and the components of
# STATUSPAGE_MAINTENANCE_COMPONENTS (their ids, separated by spaces); a Statuspage that does not
# answer never stops a deployment.
STATUSPAGE_API="${STATUSPAGE_API:-https://api.statuspage.io/v1}"
STATUS_MAINTENANCE="$SOLAR_HOME/.statuspage-maintenance"

statuspage() {
    local method="$1" path="$2" body="$3"
    "$CURL" -fsS --max-time 15 -X "$method" -H "Authorization: OAuth $STATUSPAGE_API_KEY" -H 'Content-Type: application/json' \
        --data "$body" "$STATUSPAGE_API/pages/$STATUSPAGE_PAGE_ID/$path"
}

status_maintenance_body() {
    python3 - "$1" "${STATUSPAGE_MAINTENANCE_COMPONENTS:-}" <<'PY'
import datetime, json, sys
status, ids = sys.argv[1], sys.argv[2].split()
now = datetime.datetime.now(datetime.timezone.utc)
incident = {"status": status, "components": {i: ("under_maintenance" if status == "in_progress" else "operational") for i in ids}}
if status == "in_progress":
    incident.update({
        "name": "Mise à jour de Solar",
        "body": "Solar est mis à jour : il est indisponible quelques minutes.",
        "scheduled_for": now.isoformat(), "scheduled_until": (now + datetime.timedelta(minutes=20)).isoformat(),
        "component_ids": ids, "deliver_notifications": False, "scheduled_remind_prior": False,
    })
else:
    incident["body"] = "Solar est de nouveau disponible."
print(json.dumps({"incident": incident}))
PY
}

status_maintenance_start() {
    [ -n "${STATUSPAGE_API_KEY:-}" ] && [ -n "${STATUSPAGE_PAGE_ID:-}" ] || return 0
    local id
    id=$(statuspage POST incidents "$(status_maintenance_body in_progress)" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])') \
        || { log "Page de statut : maintenance non annoncée"; return 0; }
    echo "$id" > "$STATUS_MAINTENANCE"
    trap status_maintenance_end EXIT
    log "Page de statut : maintenance annoncée"
}

status_maintenance_end() {
    [ -f "$STATUS_MAINTENANCE" ] || return 0
    local id
    id=$(cat "$STATUS_MAINTENANCE")
    rm -f "$STATUS_MAINTENANCE"
    if statuspage PATCH "incidents/$id" "$(status_maintenance_body completed)" > /dev/null; then
        log "Page de statut : maintenance terminée"
    else
        log "Page de statut : maintenance à terminer à la main"
    fi
}

# All of Solar's services stopped (pm2 keeps them, stopped): the proxy shows the maintenance page
stop_services() {
    "$PM2" stop "/^solar-/" > /dev/null 2>&1 || true
    log "Services arrêtés : page de maintenance"
}

# Puts a built release in service: the link, pm2, the check; back to `previous` if it does not answer
activate() {
    local name="$1" previous="$2"
    local dir="$RELEASES/$name"

    section "Mise en service"
    switch_to "$name"
    restart_services

    section "Vérification"
    if wait_healthy; then
        log "Le site et l'API répondent : $name est en service"
    else
        log "Pas de réponse après ${HEALTH_TIMEOUT}s"
        local back=0
        if [ -n "$previous" ] && [ "$previous" != "$name" ] && [ -d "$RELEASES/$previous" ]; then
            log "Retour à la version précédente : $previous"
            switch_to "$previous"
            restart_services_fresh
            if wait_healthy; then
                back=1
                log "La version précédente répond de nouveau"
            fi
            # Gone, so that a later rollback never goes back to it
            rm -rf "${RELEASES:?}/$name"
        fi
        # Nothing answers: stopped, so visitors get the maintenance page rather than errors
        [ "$back" = 1 ] || stop_services
        fail "déploiement de $(release_commit "$name") annulé (journaux : pm2 logs --lines 100)"
    fi

    # The review demo, if it runs (scripts/deploy/demo.sh), follows the new release; never a reason to fail
    if [ -f "$CURRENT/scripts/deploy/demo.sh" ]; then
        SOLAR_HOME="$SOLAR_HOME" PM2="$PM2" NPX="$NPX" bash "$CURRENT/scripts/deploy/demo.sh" after-deploy || log "Démo : non mise à jour (solar-demo status)"
    fi

    # This script updates itself from the release now in service
    if [ -f "$dir/scripts/deploy/solar-deploy.sh" ] && [ -d "$SOLAR_HOME/bin" ]; then
        install -m 0755 "$dir/scripts/deploy/solar-deploy.sh" "$SOLAR_HOME/bin/solar-deploy"
    fi
    prune
    section "Terminé : $(release_commit "$name")"
}

cmd_rollback() {
    exec 9> "$LOCK"
    flock -w 1800 9 || fail "un déploiement est en cours"
    local previous
    previous=$(previous_release)
    [ -n "$previous" ] || fail "aucune version précédente"
    log "Retour à $previous ($(release_commit "$previous"))"
    switch_to "$previous"
    restart_services_fresh
    wait_healthy || fail "$previous ne répond pas (pm2 logs --lines 100)"
    log "$previous est en service"
}

# After an edit of shared/.env: copied into the version in service, services restarted with it.
# NEXT_PUBLIC_* values are read when the site is built: for those, FORCE=1 solar-deploy deploy.
cmd_reload_env() {
    exec 9> "$LOCK"
    flock -w 1800 9 || fail "un déploiement est en cours"
    [ -L "$CURRENT" ] || fail "aucune version en service"
    install -m 0600 "$SHARED/.env" "$CURRENT/.env"
    "$PM2" reload "/^solar-/" --update-env > /dev/null
    wait_healthy || fail "les services ne répondent pas après le changement du .env (pm2 logs --lines 100)"
    log ".env rechargé dans $(current_release)"
}

cmd_status() {
    local current
    current=$(current_release)
    echo "En service : ${current:-aucune} ($(release_commit "$current"))"
    echo "Versions gardées :"
    for release in $(releases); do
        printf '  %s %s\n' "$([ "$release" = "$current" ] && echo '*' || echo ' ')" "$release"
    done
    "$PM2" list 2>/dev/null || true
}

# A build made by GitHub: the run's token (short-lived, given for this deploy only) on the first
# line of the input, kept in a file readable by this account alone, removed at the end
cmd_deploy_build() {
    local commit="$1" run="$2" token=""
    [[ "$commit" =~ ^[0-9a-f]{40}$ && "$run" =~ ^[0-9]{1,20}$ ]] || fail "deploy-build <commit complet> <run>"
    IFS= read -r -t 30 token || true
    [[ "$token" =~ ^[A-Za-z0-9_.-]{20,400}$ ]] || fail "jeton de GitHub absent de l'entrée"
    AUTH=$(mktemp)
    chmod 600 "$AUTH"
    printf 'Authorization: Bearer %s\n' "$token" > "$AUTH"
    unset token
    trap 'rm -f "$AUTH"' EXIT
    cmd_deploy "$commit" "$run"
}

# The deploy key may only run these, with a commit or branch name made of safe characters
cmd_ssh() {
    local request="${SSH_ORIGINAL_COMMAND:-}" action ref run extra
    read -r action ref run extra <<< "$request"
    [ -z "${extra:-}" ] || fail "commande refusée"
    case "$action" in
        deploy)
            [ -z "${run:-}" ] && [[ "${ref:-}" =~ ^[A-Za-z0-9._/-]{1,100}$ ]] || fail "commande refusée"
            cmd_deploy "$ref" ;;
        deploy-build)
            [[ "${ref:-}" =~ ^[0-9a-f]{40}$ && "${run:-}" =~ ^[0-9]{1,20}$ ]] || fail "commande refusée"
            cmd_deploy_build "$ref" "$run" ;;
        rollback) [ -z "${ref:-}" ] || fail "commande refusée"; cmd_rollback ;;
        status) [ -z "${ref:-}" ] || fail "commande refusée"; cmd_status ;;
        *) fail "commande refusée : deploy <commit>, deploy-build <commit> <run>, rollback ou status" ;;
    esac
}

case "${1:-}" in
    deploy) shift; cmd_deploy "$@" ;;
    deploy-build) shift; cmd_deploy_build "${1:-}" "${2:-}" ;;
    rollback) cmd_rollback ;;
    status) cmd_status ;;
    reload-env) cmd_reload_env ;;
    ssh) cmd_ssh ;;
    *) echo "Usage : solar-deploy deploy [commit|branche] | deploy-build <commit> <run> | rollback | status | reload-env"; exit 1 ;;
esac
