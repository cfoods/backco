#!/usr/bin/env bash
# One-time setup from the root-owned Backco checkout. Rerunning preserves the operator password.
set -euo pipefail
[[ $EUID == 0 ]] || { echo "Run sudo bash deploy/setup-update.sh"; exit 1; }
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
HOST=backco.us
STATE=/var/lib/backco-update
NGINX=/etc/nginx
SNIP=$NGINX/snippets/backco-update.conf
UNIT=/etc/systemd/system/backco-update.service
PASS=$NGINX/backco-update.htpasswd
MIN_PASSWORD=8
site() { python3 "$REPO/deploy/nginx_site.py" "$NGINX" "$HOST" "$SNIP" "${1:-find}"; }
if [[ ${1:-} == --off ]]; then
    site off >/dev/null
    nginx -t
    systemctl reload nginx
    systemctl disable --now backco-update
    exit 0
fi
if ! command -v pm2 >/dev/null; then
    for d in /root/.nvm/versions/node/*/bin; do [[ ! -x $d/pm2 ]] || export PATH="$d:$PATH"; done
fi
for tool in nginx git python3 rsync curl systemctl openssl pm2 node npm flock; do
    command -v "$tool" >/dev/null || { echo "Missing $tool on the Backco server."; exit 1; }
done
[[ $(stat -c %U "$REPO") == root && -f "$REPO/backend/server.js" && -f "$REPO/backend/update/index.html" ]] ||
    { echo "Run this in the root-owned Backco checkout used by PM2."; exit 1; }
cd "$REPO"
[[ $(git branch --show-current) == main && $(git rev-parse --abbrev-ref '@{u}') == origin/main ]] ||
    { echo "The checkout must be on main tracking origin/main."; exit 1; }
GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main
pm2 describe backco-backend >/dev/null || { echo "Cannot find backco-backend in this PM2 account."; exit 1; }
FOUND=$(site)
[[ -n "$FOUND" ]] || { echo "No backco.us server block found in nginx."; exit 1; }
mapfile -t roots < <(cut -f2 <<<"$FOUND" | grep -v '^@express$' | sort -u)
[[ ${#roots[@]} -le 1 ]] || { echo "Found different Backco web roots. No changes made."; exit 1; }
WEB=${roots[0]:-$REPO/frontend}
[[ "$WEB" == /* && -d "$WEB/home" && -d "$WEB/admin" ]] ||
    { echo "The nginx root does not look like Backco's frontend. No changes made."; exit 1; }
[[ "$WEB" != *[[:space:]]* && "$REPO" != *[[:space:]]* ]] || exit 1
nginx -t
GROUP=$(awk '$1 == "user" { gsub(";","",$2); print $2; exit }' "$NGINX/nginx.conf")
GROUP=${GROUP:-www-data}
GROUP=$(id -gn "$GROUP")
install -d -m 700 "$STATE"
install -d -m 755 "$NGINX/snippets"
if [[ ! -s "$PASS" || ${1:-} == --password ]]; then
    echo "Set the operator password here. Typing is hidden. Wait for setup to finish before opening the page."
    while true; do
        IFS= read -rsp "New Backco updater password ($MIN_PASSWORD+ characters): " FIRST || exit 1
        echo
        if (( ${#FIRST} < MIN_PASSWORD )); then
            echo "Use at least $MIN_PASSWORD characters. Try again."
            continue
        fi
        IFS= read -rsp 'Repeat the updater password: ' SECOND || exit 1
        echo
        [[ "$FIRST" == "$SECOND" ]] && break
        echo "The passwords did not match. Try again."
    done
    HASH=$(printf '%s\n' "$FIRST" | openssl passwd -6 -stdin)
    printf 'operator:%s\n' "$HASH" > "$STATE/new-pass"
    unset FIRST SECOND HASH
    install -m 640 -o root -g "$GROUP" "$STATE/new-pass" "$PASS"
    rm -f "$STATE/new-pass"
fi
cat > "$UNIT" <<SERVICE
[Unit]
Description=Backco site updater
After=network-online.target
[Service]
User=root
Group=$GROUP
RuntimeDirectory=backco-update
RuntimeDirectoryMode=0750
UMask=0022
WorkingDirectory=$REPO
ExecStart=$(command -v python3) -B $REPO/backend/update/server.py
Environment=BACKCO_REPO_DIR=$REPO
Environment=BACKCO_WEB_DIR=$WEB
Environment=HOME=/root
Environment=PM2_HOME=${PM2_HOME:-/root/.pm2}
Environment=PATH=$PATH
Restart=always
RestartSec=2
KillMode=process
[Install]
WantedBy=multi-user.target
SERVICE
systemctl daemon-reload
systemctl enable --quiet backco-update
systemctl restart backco-update
READY=
for attempt in {1..15}; do
    if curl --noproxy '*' -fsS --unix-socket /run/backco-update/service.sock --max-time 3 http://localhost/api/update >/dev/null 2>&1; then READY=1; break; fi
    sleep 1
done
[[ $READY ]] || { echo 'Updater failed to start. Check journalctl -u backco-update -n 40'; exit 1; }
KEEP=$STATE/nginx-$(date +%Y%m%d-%H%M%S)
mkdir -p "$KEEP"
mapfile -t files < <(cut -f1 <<<"$FOUND" | sort -u)
for f in "${files[@]}"; do cp -a "$f" "$KEEP/$(printf '%s' "$f" | tr / _)"; done
if [[ -f "$SNIP" ]]; then cp -a "$SNIP" "$KEEP/previous"; fi
restore_nginx() {
    for f in "${files[@]}"; do cp -a "$KEEP/$(printf '%s' "$f" | tr / _)" "$f"; done
    if [[ -f "$KEEP/previous" ]]; then cp -a "$KEEP/previous" "$SNIP"; else rm -f "$SNIP"; fi
    nginx -t && systemctl reload nginx
}
trap restore_nginx ERR
: > "$SNIP"
for path in '= /update' '= /update/' '= /api/update' '^~ /api/update/'; do
cat >> "$SNIP" <<BLOCK
location $path {
    if (\$scheme != https) { return 404; }
    auth_basic "Backco updates";
    auth_basic_user_file $PASS;
    proxy_pass http://unix:/run/backco-update/service.sock;
    proxy_set_header Authorization "";
    proxy_set_header Cookie "";
    proxy_set_header Host backco.us;
    proxy_read_timeout 75s;
    client_max_body_size 1k;
    add_header X-Frame-Options DENY always;
    add_header Cache-Control "no-store" always;
}
BLOCK
done
site add >/dev/null
nginx -t
systemctl reload nginx
# A static /update/ page and the regular Express API can both respond even if
# nginx loaded the wrong site. Check the login challenge on the actual TLS host.
check_routes() {
    local path headers
    for path in /update /update/ /api/update /api/update/check /api/update/run /api/update/run/status; do
        headers=$(curl -q --noproxy '*' -sS --max-time 3 --resolve "$HOST:443:127.0.0.1" \
            -I "https://$HOST$path") || return 1
        if ! grep -Eq '^HTTP/[^ ]+ 401([[:space:]]|$)' <<<"$headers" ||
           ! grep -Eqi '^WWW-Authenticate: Basic realm="Backco updates"[[:space:]]*$' <<<"$headers"; then
            echo "Expected the operator login at $path. Received ${headers%%$'\r'*}."
            return 1
        fi
    done
}
echo "Checking the updater page and API through nginx..."
for attempt in {1..10}; do
    if problem=$(check_routes 2>&1); then break; fi
    if (( attempt == 10 )); then
        trap - ERR
        echo "$problem" >&2
        echo "Could not verify the updater. Restoring the previous nginx configuration." >&2
        restore_nginx
        exit 1
    fi
    sleep 0.5
done
trap - ERR
echo "Setup complete. Open https://backco.us/update as operator. Select Update Backco to sync $WEB and restart backco-backend."
