#!/usr/bin/env bash
# Tests solar-deploy.sh without a server: a throwaway repository and SOLAR_HOME, and stand-ins
# for npm, npx, pm2 and curl. Linux (or WSL): bash scripts/deploy/test-deploy.sh

set -Eeuo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PASS=0

ok() { PASS=$((PASS + 1)); echo "ok   $*"; }
ko() { echo "FAIL $*"; exit 1; }

# The repository: a package.json and the deploy scripts, like Solar's
SRC="$WORK/src"
mkdir -p "$SRC/scripts/deploy" "$SRC/scripts/newrelic"
cp "$HERE/solar-deploy.sh" "$HERE/ecosystem.config.cjs" "$SRC/scripts/deploy/"
touch "$SRC/scripts/newrelic/preload.mjs"
echo '{"name":"solar","version":"1.0.0"}' > "$SRC/package.json"
git -C "$SRC" init --quiet -b stable
git -C "$SRC" -c user.email=t@t -c user.name=t add -A
git -C "$SRC" -c user.email=t@t -c user.name=t commit --quiet -m one
commit_one=$(git -C "$SRC" rev-parse HEAD)

# Stand-ins: they log what they are asked, and fail when a file says so
BIN="$WORK/bin"
mkdir -p "$BIN"
cat > "$BIN/npm" <<'EOF'
#!/usr/bin/env bash
echo "npm $*" >> "$STUB_LOG"
[ "$*" = "run build:all" ] && [ -f "$STUB_DIR/fail-build" ] && { echo "build failed" >&2; exit 1; }
exit 0
EOF
cat > "$BIN/npx" <<'EOF'
#!/usr/bin/env bash
echo "npx $*" >> "$STUB_LOG"
[ -f "$STUB_DIR/fail-migrate" ] && { echo "migration failed" >&2; exit 1; }
exit 0
EOF
cat > "$BIN/pm2" <<'EOF'
#!/usr/bin/env bash
echo "pm2 $*" >> "$STUB_LOG"
[ "$1" = "jlist" ] && { cat "$STUB_DIR/pm2.json" 2>/dev/null || echo '[]'; }
exit 0
EOF
cat > "$BIN/curl" <<'EOF'
#!/usr/bin/env bash
# Healthy unless "unhealthy" names the release in service
target=$(readlink "$SOLAR_HOME/current" 2>/dev/null || true)
if [ -f "$STUB_DIR/unhealthy" ] && [ "$(cat "$STUB_DIR/unhealthy")" = "$(basename "$target")" ]; then
  [[ "$*" == *"%{http_code}"* ]] && echo 502
  exit 22
fi
[[ "$*" == *"%{http_code}"* ]] && echo 200
exit 0
EOF
chmod +x "$BIN"/*

export SOLAR_HOME="$WORK/home" STUB_DIR="$WORK/stub" STUB_LOG="$WORK/stub/log"
mkdir -p "$SOLAR_HOME/shared" "$SOLAR_HOME/bin" "$STUB_DIR"
echo "SECRET=x" > "$SOLAR_HOME/shared/.env"
cat > "$SOLAR_HOME/deploy.conf" <<EOF
REPO_URL="$SRC"
BRANCH=stable
KEEP=2
HEALTH_TIMEOUT=6
NPM="$BIN/npm"
NPX="$BIN/npx"
PM2="$BIN/pm2"
CURL="$BIN/curl"
EOF
deploy() { bash "$HERE/solar-deploy.sh" "$@"; }
current() { basename "$(readlink "$SOLAR_HOME/current")"; }
commit_of() { cat "$SOLAR_HOME/current/.solar-commit"; }
new_commit() {
    echo "$1" > "$SRC/change.txt"
    git -C "$SRC" -c user.email=t@t -c user.name=t add -A
    git -C "$SRC" -c user.email=t@t -c user.name=t commit --quiet -m "$1"
    sleep 1 # release folders are named to the second
    git -C "$SRC" rev-parse HEAD
}

# 1. First deploy: a release, linked, with the shared .env, the steps in order, the script installed
deploy deploy > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "first deploy"; }
[ "$(commit_of)" = "$commit_one" ] || ko "current is not the first commit"
# A real file (Next.js refuses links leading out of the project), readable by its owner only
[ -f "$SOLAR_HOME/current/.env" ] && [ ! -L "$SOLAR_HOME/current/.env" ] || ko ".env is not a copy"
[ "$(cat "$SOLAR_HOME/current/.env")" = "SECRET=x" ] || ko ".env content"
[ "$(stat -c %a "$SOLAR_HOME/current/.env")" = 600 ] || ko ".env readable by others"
grep -q "npm ci" "$STUB_LOG" && grep -q "npx prisma migrate deploy" "$STUB_LOG" && grep -q "npm run build:all" "$STUB_LOG" || ko "steps missing"
grep -q "pm2 startOrReload $SOLAR_HOME/current/scripts/deploy/ecosystem.config.cjs --update-env" "$STUB_LOG" || ko "pm2 not restarted from current"
# Built while running, then stopped (maintenance page), then migrated, then started
line() { grep -n "$1" "$STUB_LOG" | head -1 | cut -d: -f1; }
[ "$(line 'npm run build:all')" -lt "$(line 'pm2 stop /^solar-/')" ] || ko "services stopped before the build"
[ "$(line 'pm2 stop /^solar-/')" -lt "$(line 'npx prisma migrate deploy')" ] || ko "migrations while the services run"
[ "$(line 'npx prisma migrate deploy')" -lt "$(line 'pm2 startOrReload')" ] || ko "services started before the migrations"
[ -x "$SOLAR_HOME/bin/solar-deploy" ] || ko "solar-deploy not installed"
ok "first deploy"

# 2. Same commit again: nothing done
: > "$STUB_LOG"
deploy deploy > "$WORK/out" 2>&1 || ko "second deploy"
grep -q "déjà en service" "$WORK/out" && ! grep -q "npm ci" "$STUB_LOG" || ko "same commit rebuilt"
ok "same commit: nothing to do"

# 3. A failed build: the version in service stays, the unfinished folder goes
first=$(current)
commit_two=$(new_commit two)
touch "$STUB_DIR/fail-build"
: > "$STUB_LOG"
if deploy deploy > "$WORK/out" 2>&1; then ko "a failed build succeeded"; fi
rm "$STUB_DIR/fail-build"
! grep -q "pm2 stop" "$STUB_LOG" || ko "services stopped for a failed build"
[ "$(current)" = "$first" ] || ko "current changed after a failed build"
[ "$(ls "$SOLAR_HOME/releases" | wc -l)" = 1 ] || ko "unfinished release left behind"
ok "failed build: the version in service stays, never stopped"

# 3b. A failed migration: the services, stopped for it, start again on the version in service
touch "$STUB_DIR/fail-migrate"
: > "$STUB_LOG"
if deploy deploy > "$WORK/out" 2>&1; then ko "a failed migration succeeded"; fi
rm "$STUB_DIR/fail-migrate"
[ "$(current)" = "$first" ] || ko "current changed after a failed migration"
grep -q "pm2 restart /^solar-/" "$STUB_LOG" || ko "services not restarted after a failed migration"
[ "$(ls "$SOLAR_HOME/releases" | wc -l)" = 1 ] || ko "release of a failed migration left behind"
ok "failed migration: the previous version starts again"

# 4. Second version, then an unhealthy third: back to the second by itself
deploy deploy > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "deploy two"; }
[ "$(commit_of)" = "$commit_two" ] || ko "two not in service"
second=$(current)
commit_three=$(new_commit three)
# The third release's folder name is not known in advance: any new one is unhealthy
cat > "$BIN/curl" <<'EOF'
#!/usr/bin/env bash
target=$(basename "$(readlink "$SOLAR_HOME/current")")
if [ "$target" != "$(cat "$STUB_DIR/healthy")" ]; then [[ "$*" == *"%{http_code}"* ]] && echo 502; exit 22; fi
[[ "$*" == *"%{http_code}"* ]] && echo 200
exit 0
EOF
echo "$second" > "$STUB_DIR/healthy"
: > "$STUB_LOG"
if deploy deploy > "$WORK/out" 2>&1; then ko "an unhealthy release succeeded"; fi
[ "$(current)" = "$second" ] || ko "not back on two after a failed check"
grep -q "Retour à la version précédente" "$WORK/out" || ko "rollback not reported"
# Started again from scratch: nothing pm2 kept from the failed release (node options, program)
grep -q "pm2 delete /^solar-/" "$STUB_LOG" && grep -q "pm2 start $SOLAR_HOME/current/scripts/deploy/ecosystem.config.cjs --update-env" "$STUB_LOG"     || ko "previous release reloaded instead of started from scratch"
ok "unhealthy release: back to the previous one, services started from scratch"

# 4b. Nothing answers, not even the previous version: stopped, the maintenance page shows
echo "none" > "$STUB_DIR/healthy"
: > "$STUB_LOG"
if deploy deploy > "$WORK/out" 2>&1; then ko "a release succeeded with nothing answering"; fi
[ "$(tail -1 "$STUB_LOG")" = "pm2 stop /^solar-/" ] || ko "services left running with nothing answering"
echo "$second" > "$STUB_DIR/healthy"
deploy rollback > /dev/null 2>&1 || true
ok "nothing answers: services stopped, maintenance page"

# 5. rollback, and old releases pruned (KEEP=2, current and previous always kept)
cat > "$BIN/curl" <<'EOF'
#!/usr/bin/env bash
[[ "$*" == *"%{http_code}"* ]] && echo 200
exit 0
EOF
deploy deploy > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "deploy three"; }
[ "$(commit_of)" = "$commit_three" ] || ko "three not in service"
deploy rollback > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "rollback"; }
[ "$(current)" = "$second" ] || ko "rollback did not go back to two"
[ "$(ls "$SOLAR_HOME/releases" | wc -l)" -le 3 ] || ko "old releases not pruned"
ok "rollback and pruning"

# 6. The deploy key runs only the allowed commands
for bad in "bash" "deploy x;rm -rf /" "deploy \$(id)" "rollback now" "status x" "deploy a b"; do
    if SSH_ORIGINAL_COMMAND="$bad" deploy ssh > /dev/null 2>&1; then ko "allowed: $bad"; fi
done
SSH_ORIGINAL_COMMAND="status" deploy ssh > /dev/null 2>&1 || ko "status refused"
SSH_ORIGINAL_COMMAND="deploy $commit_three" deploy ssh > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "deploy by commit refused"; }
[ "$(commit_of)" = "$commit_three" ] || ko "deploy by commit did not deploy it"
ok "deploy key: only deploy <commit>, rollback, status"

# 7. A rollback starts every service again from scratch, whatever pm2 kept (an older install here)
echo '[{"name":"solar-api","pm2_env":{"pm_cwd":"/home/old/Solar/apps/api"}}]' > "$STUB_DIR/pm2.json"
: > "$STUB_LOG"
deploy rollback > /dev/null 2>&1 || ko "rollback with stale pm2"
grep -q "pm2 delete /^solar-/" "$STUB_LOG" || ko "rollback reloaded the services instead of starting them again"
! grep -q "pm2 startOrReload" "$STUB_LOG" || ko "rollback reloaded the services"
ok "rollback: services started again from scratch"

# 8. A kept release (rolled back from) comes back without being rebuilt
# Test 7 went back to "two": "three" is still kept, built
[ "$(commit_of)" = "$commit_two" ] || ko "not on two before reuse"
: > "$STUB_LOG"
deploy deploy "$commit_three" > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "redeploy kept release"; }
[ "$(commit_of)" = "$commit_three" ] || ko "kept release not back in service"
grep -q "Déjà construite" "$WORK/out" && ! grep -q "npm ci" "$STUB_LOG" || ko "kept release rebuilt"
ok "kept release: back in service without rebuilding"

# 9. reload-env: the shared .env copied into the version in service, services reloaded
echo "SECRET=y" > "$SOLAR_HOME/shared/.env"
: > "$STUB_LOG"
deploy reload-env > "$WORK/out" 2>&1 || { cat "$WORK/out"; ko "reload-env"; }
[ "$(cat "$SOLAR_HOME/current/.env")" = "SECRET=y" ] || ko ".env not reloaded"
grep -q "pm2 reload /^solar-/ --update-env" "$STUB_LOG" || ko "services not reloaded"
ok "reload-env"

# 9b. New Relic paused (no licence key): services started with its preload, or the site by node
# itself, are started again as before it (1.0.3 rolled back to 1.0.2 kept the preload and crashed)
preload="$SOLAR_HOME/current/scripts/newrelic/preload.mjs"
cat > "$STUB_DIR/pm2.json" <<EOF
[{"name":"solar-web","pm2_env":{"pm_cwd":"$SOLAR_HOME/current/apps/web","pm_exec_path":"$SOLAR_HOME/current/node_modules/next/dist/bin/next","node_args":["--import","$preload"]}},
 {"name":"solar-api","pm2_env":{"pm_cwd":"$SOLAR_HOME/current/apps/api","pm_exec_path":"$SOLAR_HOME/current/apps/api/dist/index.js","node_args":["--import","$preload"]}},
 {"name":"solar-ws","pm2_env":{"pm_cwd":"$SOLAR_HOME/current/apps/ws","pm_exec_path":"$SOLAR_HOME/current/apps/ws/dist/index.js","node_args":[]}}]
EOF
: > "$STUB_LOG"
deploy deploy "$commit_two" > /dev/null 2>&1 || ko "deploy with New Relic's preload left in pm2"
grep -q "pm2 delete solar-web" "$STUB_LOG" || ko "site started by node kept without a key"
grep -q "pm2 delete solar-api" "$STUB_LOG" || ko "preload kept without a key"
! grep -q "pm2 delete solar-ws" "$STUB_LOG" || ko "up-to-date service restarted from scratch"
ok "New Relic paused without a key: services started with it replaced, the others kept"

# 9c. With a licence key: services started without the preload (the site through npm) are replaced
cat > "$STUB_DIR/pm2.json" <<EOF
[{"name":"solar-web","pm2_env":{"pm_cwd":"$SOLAR_HOME/current/apps/web","pm_exec_path":"/usr/bin/npm","node_args":[]}},
 {"name":"solar-api","pm2_env":{"pm_cwd":"$SOLAR_HOME/current/apps/api","pm_exec_path":"$SOLAR_HOME/current/apps/api/dist/index.js","node_args":["--import","$preload"]}}]
EOF
: > "$STUB_LOG"
NEW_RELIC_LICENSE_KEY=test deploy deploy > /dev/null 2>&1 || ko "deploy with a key and an older pm2 setup"
grep -q "pm2 delete solar-web" "$STUB_LOG" || ko "site started through npm kept"
! grep -q "pm2 delete solar-api" "$STUB_LOG" || ko "up-to-date service restarted from scratch"
rm -f "$STUB_DIR/pm2.json"
ok "with a key: pm2 services started without New Relic replaced, the others kept"

# 10. A failure reported once (the trap is not run again by the steps' subshells)
commit_four=$(new_commit four)
touch "$STUB_DIR/fail-build"
deploy deploy > "$WORK/out" 2>&1 && ko "failed build succeeded"
rm "$STUB_DIR/fail-build"
[ "$(grep -c "Échec du build" "$WORK/out")" = 1 ] || ko "failure reported $(grep -c "Échec du build" "$WORK/out") times"
ok "failure reported once"

echo "$PASS tests passed"
