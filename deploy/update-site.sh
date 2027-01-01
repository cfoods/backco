#!/usr/bin/env bash
# Called by backco-update.service with its own privileges. No commands or paths come from the browser.
set -Eeuo pipefail
REPO=${BACKCO_REPO_DIR:?}
WEB=${BACKCO_WEB_DIR:?}
STATE=${BACKCO_UPDATE_DIR:?}
RUN=${BACKCO_UPDATE_RUN:?}
export GIT_TERMINAL_PROMPT=0
mkdir -p "$STATE/backups"
EVENTS=$STATE/$RUN.events
WORK=$STATE/backups/$RUN
exec >>"$STATE/$RUN.log" 2>&1
ev() { printf 'E %s %s %s %s\n' "$(date +%s%3N)" "$1" "$2" "${3:-}" >>"$EVENTS"; }
fail() { ev "$STEP" failed "$1"; ev run failed "$1"; exit 1; }
g() { git -C "$REPO" "$@"; }
pm() { pm2 restart backco-backend --update-env; }
check_site() {
    local result
    result=$(curl --noproxy '*' --max-time 5 -fsS --resolve backco.us:443:127.0.0.1 -o /dev/null -w '%{http_code}' "https://backco.us$1") || return 1
    [[ $result == 200 || ( $1 == / && $result == 30[1278] ) ]]
}
healthy() {
    for _ in {1..12}; do
        if curl --noproxy '*' -fsS --max-time 3 -o /dev/null http://127.0.0.1:3000/demo &&
           check_site / && check_site /home/ && check_site /demo; then return 0; fi
        sleep 1
    done
    return 1
}
STEP=pull
OLD='' NEW='' SYNCED='' MOVED='' PULLED='' RESTARTED='' SAME=''
rollback() {
    trap - ERR HUP INT TERM
    set +e
    ev "$STEP" failed "See the private update log."
    if [[ ! $PULLED && ! $SYNCED && ! $RESTARTED && ! $MOVED ]]; then
        ev run failed "Stopped at $STEP before changing the live site."
        exit 1
    fi
    ev rollback running
    local bad=
    if [[ $PULLED ]]; then
        # --keep refuses to overwrite concurrent edits, unlike a hard reset.
        if [[ "$(g rev-parse HEAD)" == "$NEW" ]]; then g reset --keep "$OLD" || bad=1; else bad=1; fi
    fi
    if [[ $SYNCED ]]; then
        rsync -a --checksum "$WORK/pages/" "$WEB/" || bad=1
        # Remove only assets added by this run if their bytes are still ours.
        python3 - "$WORK/release/frontend" "$WORK/pages" "$WEB" <<'PY' || bad=1
import filecmp, sys
from pathlib import Path
src, previous, web = map(Path, sys.argv[1:])
for f in src.rglob('*'):
    rel=f.relative_to(src)
    dest=web/rel
    if f.is_file() and not (previous/rel).exists() and dest.is_file() and not dest.is_symlink() and dest.resolve().is_relative_to(web.resolve()) and filecmp.cmp(f,dest,shallow=False):
        dest.unlink()
PY
    fi
    if [[ $MOVED ]]; then
        if [[ -d "$REPO/backend/node_modules" ]]; then mv "$REPO/backend/node_modules" "$WORK/rejected-modules" || bad=1; fi
        mv "$WORK/previous-modules" "$REPO/backend/node_modules" || bad=1
    fi
    if [[ $RESTARTED || $MOVED ]]; then pm || bad=1; fi
    healthy || bad=1
    if [[ $bad ]]; then
        ev rollback failed; ev run failed "Recovery needs attention. Inspect the private server log and backup."
    else
        ev rollback ok; ev run rolled_back "The $STEP step failed. The previous version is back and responding."
    fi
    exit 1
}
trap rollback ERR HUP INT TERM
exec 9>"$STATE/deploy.lock"
flock -n 9 || fail "Another update is running."
ev run started "$RUN"
ev pull running
[[ -d "$WEB/home" && -d "$WEB/admin" && -f "$REPO/backend/server.js" && -d "$REPO/frontend" ]] || fail "Check the live folder and the Git checkout."
[[ $(g branch --show-current) == main && $(g rev-parse --abbrev-ref '@{u}') == origin/main ]] || fail "Expected main tracking origin/main."
if ! g diff --quiet || ! g diff --cached --quiet; then
    # Show the operator which tracked file blocked the update without exposing its contents.
    changes=$(g -c core.quotePath=true status --porcelain=v1 --untracked-files=no --no-renames)
    [[ -n $changes ]] || fail "Could not verify the Git checkout. No files changed."
    mapfile -t paths <<<"$changes"
    first=${paths[0]:3:150}
    if (( ${#paths[@]} > 1 )); then first+=" and $((${#paths[@]} - 1)) more"; fi
    fail "Local edits in $first. The updater left them in place. Review the changes on the server before retrying."
fi
pm2 describe backco-backend >/dev/null || fail "PM2 could not find backco-backend."
OLD=$(g rev-parse HEAD)
ev run from "$OLD"
LIVE=$OLD
if [[ -e "$STATE/live-commit" ]]; then
    read -r LIVE < "$STATE/live-commit"
    if [[ ! "$LIVE" =~ ^[0-9a-f]{40}$ ]] || ! g merge-base --is-ancestor "$LIVE" "$OLD"; then
        fail "The live version has diverged from this checkout."
    fi
fi
g fetch --quiet origin main
g merge-base --is-ancestor "$OLD" origin/main || fail "The server has commits outside origin/main. No files changed."
mkdir -p "$WORK/release"
if [[ "$(realpath "$REPO/frontend")" == "$(realpath "$WEB")" ]]; then SAME=1; fi
# Fetch before applying. Check the exact incoming snapshot, including when nginx serves the checkout directly.
NEW=$(g rev-parse origin/main)
g archive "$NEW" frontend backend | tar -x -C "$WORK/release"
[[ -f "$WORK/release/backend/server.js" && -d "$WORK/release/frontend/home" && -d "$WORK/release/frontend/admin" ]] || fail "Incomplete release."
[[ -z "$(g ls-tree -r --name-only "$NEW" -- .env backend/.env frontend/.env backend/node_modules)" ]] || fail "A server environment file was included in the release."
[[ -z "$(find "$WORK/release/frontend" -type l -print -quit)" ]] || fail "The frontend contains a symbolic link."
ev pull ok "GitHub main at ${NEW:0:7}"
STEP=check
ev check running
while IFS= read -r -d '' file; do node --check "$file"; done < <(find "$WORK/release/backend" -name '*.js' -type f -print0)
DEPS=
MODULES="$REPO/backend/node_modules"
if ! g diff --quiet "$LIVE" "$NEW" -- backend/package.json backend/package-lock.json; then
    DEPS=1
    MODULES="$WORK/release/backend/node_modules"
    (cd "$WORK/release/backend"
     if [[ -f package-lock.json ]]; then npm ci --ignore-scripts --omit=dev --no-audit --no-fund
     else npm install --ignore-scripts --omit=dev --no-package-lock --no-audit --no-fund; fi)
fi
# Test the dependencies that PM2 will actually use, including the invoice PDF route.
if [[ -f "$WORK/release/backend/routes/invoices.js" ]]; then
    (cd "$WORK/release/backend" && NODE_PATH="$MODULES" node -e "require('./routes/invoices')") ||
        fail "The invoice route could not load. Check the server dependencies in the private update log."
fi
if [[ -f "$WORK/release/backend/test/demo.test.js" ]]; then
    NODE_PATH="$MODULES" node --test "$WORK/release/backend/test/demo.test.js"
fi
ev check ok
STEP=backup
ev backup running
mkdir -p "$WORK/pages"
rsync -a "$WEB/" "$WORK/pages/"
ev backup ok
STEP=copy
ev copy running
# Refuse a second, unreviewed commit arriving during the checks.
g pull --ff-only origin main
if [[ "$(g rev-parse HEAD)" != "$OLD" ]]; then PULLED=1; fi
if [[ "$(g rev-parse HEAD)" != "$NEW" ]]; then NEW=$(g rev-parse HEAD); rollback; fi
if [[ -n $DEPS ]]; then
    mv "$REPO/backend/node_modules" "$WORK/previous-modules"
    MOVED=1
    mv "$WORK/release/backend/node_modules" "$REPO/backend/node_modules"
fi
if [[ ! $SAME ]]; then
    SYNCED=1
    rsync -a --checksum --delay-updates --exclude='.env*' "$WORK/release/frontend/" "$WEB/"
fi
ev copy ok
STEP=restart
ev restart running
RESTARTED=1
pm
ev restart ok
STEP=health
ev health running
healthy
ev health ok
# The private backup and log are kept. The staging copy is disposable.
rm -rf -- "$WORK/release"
printf '%s\n' "$NEW" > "$STATE/live-commit.tmp"
mv "$STATE/live-commit.tmp" "$STATE/live-commit"
trap - ERR HUP INT TERM
ev run "done" "$NEW"
# Only the operator service itself may need a reload. PM2 has already restarted.
if ! g diff --quiet "$LIVE" "$NEW" -- backend/update/server.py backend/update/lemro_agent.py; then systemctl --no-block restart backco-update.service; fi
