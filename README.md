# 91kitchen

Homely breakfast, booked the night before. Landing page, installable app (PWA), backend and database in one repository.

| Branch | Runs on | What it is |
|---|---|---|
| `main` | DigitalOcean Droplet | The real thing: server, database, sign-in, orders |
| `dev` | https://urperfectdude.github.io/91kitchen/ | Preview. Pages can't run a server, so orders are simulated in the browser |

## Set up the Droplet

Ubuntu 24.04. Nothing is compiled on the server, and the app is limited to 384 MB of memory. If Apache already serves other sites there, the installer leaves them alone and adds 91kitchen behind it; HTTPS then comes from `certbot --apache -d your-domain -d admin.your-domain`. The public needs ports 80 and 443. SSH can stay limited to your IPs: deployments need no inbound access.

```sh
sudo git clone https://github.com/urperfectdude/91kitchen.git /opt/91kitchen
sudo /opt/91kitchen/deploy/install.sh     # installs Docker, creates .env, then stops
sudo nano /opt/91kitchen/.env             # site and admin addresses, admin numbers
sudo /opt/91kitchen/deploy/install.sh     # deploys
```

Browsers share a customer's location only over `https://`, so “Use my location” needs the domain. Point your domain's DNS at the Droplet before using an `https://` address. Caddy then gets the certificate by itself.

## How a release works

1. Branch from `dev` and open a pull request into `dev`. Merging updates the preview.
2. Open a pull request from `dev` into `main` and merge it.
3. Every two minutes a worker on the Droplet asks GitHub for the newest commit on `main` that passed CI. It downloads the image CI built for that commit, starts it and checks it. If the check fails, the previous release comes back.

To roll back, revert the commit on `main`.

This is a timer on the Droplet and not a GitHub self-hosted runner because the repository is public: a stranger's pull request could run code on a self-hosted runner.

```sh
journalctl -u 91kitchen-deploy -f                 # deployments
cd /opt/91kitchen && sudo docker compose logs -f app   # server, including sign-in codes while SMS_PROVIDER=log
sudo docker compose up -d                         # see "Changing settings"
```

**Changing settings:** edit `.env`, then run `sudo COMMIT=$(cat .deploy/live) docker compose up -d`. `SITE_URL` is also built into the image: change it in the repository's Actions variables too.

## Database

SQLite, in the `data` Docker volume. The server saves a copy every day in `/data/backups` and keeps 14. Those copies are on the same disk, so also turn on Droplet backups or copy them elsewhere:

```sh
sudo docker compose cp app:/data/backups ./backups
```

Schema changes go at the end of `MIGRATIONS` in `server/db.js` and run at startup. Keep them additive, so the previous release still works after a rollback.

## Work on it

Needs Node 24.

```sh
npm ci
npm run dev        # browser-only version: http://localhost:4191/91kitchen/
npm run dev:api    # with the server and database: http://localhost:8080/
npx playwright install chromium   # once
npm test
```

With `npm run dev:api`, sign-in codes are printed in the terminal. Copy `.env.example` to `.env` to set admin numbers.

- `site/js/menu.js`: plans, delivery times and the price formula, shared by the pages and the server
- `site/js/dishes.js`, `site/js/chef.js`, `site/js/areas.js`: the starting menu, chef profile and delivery area. The server copies them into the database once. After that, the chef edits the menu and his profile in the app under Account → Chef console, an admin edits locations and chefs in the admin panel, and the landing page is built from the database on every visit
- `site/index.html`, `site/css/landing.css`, `site/js/landing.js`: landing page
- `site/app/`: the app, for customers and chefs
- `site/admin/`: the admin panel, served only on `ADMIN_URL`. Locally: http://admin.localhost:8080/
- `server/kitchen.js`: booking, pricing, refund and order rules
- `server/auth.js`, `server/payments.js`, `server/db.js`: sign-in, payments, database
- `deploy/`: Droplet setup and deploy worker

Fonts are Figtree and Kalam, under the SIL Open Font License (`site/fonts/OFL.txt`).
