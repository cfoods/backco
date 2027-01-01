# Backco updates

## Install once on the Backco droplet

Run this in the checkout that owns the running service. The installer expects the current root-owned setup, with the PM2 process named `backco-backend` listening on port 3000.

```bash
cd /root/backco && git pull --ff-only && sudo bash deploy/setup-update.sh
```

Use a unique password of at least 8 characters for `operator`. Type it twice at the terminal prompts. No characters appear while you type. If the two entries differ, setup will ask again.

Wait for **Setup complete** before opening the page. The installer checks the service and verifies that the page and API both require the updater login through the local HTTPS site. If the route check fails, it restores the previous nginx configuration. The public folder contains only a setup notice. The private service serves the dashboard.

If an older page shows **Route not found**, finish setup in the terminal and reopen [backco.us/update](https://backco.us/update). To restart a setup interrupted at the password prompt, run the command above again.

## Publish

1. Visit [backco.us/update](https://backco.us/update). Use the updater login, then choose **Check for updates**.
2. Press **Update Backco**. The service checks GitHub main, validates the release and backs up the pages. It pulls the changes with fast-forward only, runs rsync if nginx serves a separate copy, and restarts `backco-backend` with `--update-env`. The backend may pause briefly. The first run syncs the site even though the install command already pulled the code.
3. Wait for **Updated**. The updater checks the local backend, public homepage, home folder and demo route. To test the installed website key, open a new session from [LEMRO Admin → Golf courses](https://lemro.us/admin/#/courses).

The update service uses a private Unix socket and runs the privileged steps. The browser cannot choose a command, branch or repository. The ordinary Backco accounts do not control deployment. Access to push to main is also access to change the code deployed on this server.

If a check fails before deployment, the live pages stay in place. If deployment fails after a pull, the service attempts to restore the previous checkout, pages and dependencies, then checks again. An update leaves unrelated live files intact. Backups, history and private logs stay in `/var/lib/backco-update`. Monitor free space there.

## Manage the updater

- To change the password, run `sudo bash deploy/setup-update.sh --password`.
- To disable the page and the service, run `sudo bash deploy/setup-update.sh --off`.
- To inspect the service, run `sudo journalctl -u backco-update -n 40 --no-pager`.
- To inspect Backco, run `pm2 status backco-backend`. The service expects the same PM2 home as installation.
- Run `python3 backend/update/test_update.py` for a temporary Git repository test with simulated process control and health checks.
