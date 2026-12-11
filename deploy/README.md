# Deploying to the Raspberry Pi

The production setup (the site runs on the Pi 3B+ behind a Cloudflare Tunnel):

- On every push to main that passes CI, GitHub Actions builds the arm64 image and pushes it to `ghcr.io/takuminmin-m/blog:latest` (`.github/workflows/image.yml`).
- On the Pi, `blog-update.timer` runs `deploy/bin/update` every 5 minutes: it pulls this repository, the content repository, and the image, restarts a container that went unhealthy, then runs `contents:sync` when the content or the image changed.
- OS packages upgrade themselves (`unattended-upgrades`, set up by `bin/install`): Debian security and Raspberry Pi updates at about 02:30, and the Pi reboots at 03:00 only when an update needs it (`/var/run/reboot-required`). The containers come back by themselves. Check with `sudo cat /var/log/unattended-upgrades/unattended-upgrades.log`.
- Photos aren't in the content repository. Send them from the Mac with `deploy/bin/push-photos`.
- The Pi opens no ports. cloudflared connects to Cloudflare, and TLS ends at Cloudflare.

## Directory layout on the Pi

```
/srv/blog/          # <root>. Any other directory works too
  app/              # this repository (deploy/.env lives only here)
  content/          # the content repository plus the photos sent from the Mac
  storage/          # SQLite and the Active Storage files. Rebuilt from content/, so it needs no backup
```

## Prerequisites

- Cloudflare: register the domain, then create a tunnel and give it a Public Hostname of `<domain>` → `HTTP` / `app:80`. Note down the tunnel's token.
- GitHub: make both repositories public. Once the first image is built, make the `blog` package public too (profile → Packages → blog → Package settings → Change visibility).
- Pi: 64-bit Raspberry Pi OS Lite, reachable over SSH from the Mac, with Docker installed:

  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER   # takes effect once you log in again
  ```

## First-time setup (on the Pi, as the first user, uid 1000)

```bash
sudo install -d -o $USER -g $USER /srv/blog
git clone https://github.com/takuminmin-m/blog.git /srv/blog/app
cd /srv/blog/app/deploy
cp .env.example .env && nano .env   # APP_HOST, TUNNEL_TOKEN
bin/install                         # generates SECRET_KEY_BASE, clones content, creates storage, starts the timer
```

Then, from the Mac:

```bash
deploy/bin/push-photos <user>@blog.local
```

This does the first `contents:sync`. Until the photos arrive, `update` refuses to sync (otherwise it would delete every Picture).

## Maintenance page (Cloudflare Worker)

When the Pi is down (a power cut, the tunnel or the app stopped), Cloudflare shows its own error page (1033 for the tunnel). `deploy/maintenance/worker.js` is a Worker that passes requests on to the Pi and shows a maintenance page (503 with `Retry-After`) when they can't reach it. Variants already in Cloudflare's cache keep being served without it. Set it up once in the Cloudflare dashboard; nothing deploys it automatically, so paste it again after changing the file:

1. Workers & Pages → Create → Start with Hello World, named `blog-maintenance` → Deploy, then Edit code: replace the code with `deploy/maintenance/worker.js` and Deploy. Under Domains, turn off its `workers.dev` URL: there it has no origin to pass requests on to.
2. The domain → Workers Routes → Add route: `<domain>/*`, Worker: the one above, Request limit failure mode: Fail open, so past the free plan's daily requests the site goes on without the Worker instead of failing. A route, not a Custom Domain, which would make the Worker the origin and bypass the tunnel.
3. Add a second route `<domain>/rails/active_storage/*` with Worker: None, so the variants (and Cloudflare's cache of them) skip the Worker and don't count against its free daily requests.

To check it, stop the tunnel on the Pi and open the site, then start it again:

```bash
cd /srv/blog/app/deploy && docker compose stop tunnel
docker compose start tunnel
```

## Day to day

| What | How | When it goes live |
| --- | --- | --- |
| Code | merge into main | about 5 minutes after the image build finishes |
| Articles and static pages | push the content repository | within 5 minutes |
| Photos | `deploy/bin/push-photos <host>` on the Mac | right away |

## Operations (on the Pi)

```bash
journalctl -u blog-update -f                  # update runs (errors from a failed sync go here too)
cd /srv/blog/app/deploy && docker compose logs -f app
docker compose exec app bin/rails console
```

- To stop automatic updates: `sudo systemctl disable --now blog-update.timer` (the blog) or `apt-daily-upgrade.timer` (the OS)

## Backups

`storage/` needs none: the databases are an index of `content/`, and the Active Storage files are copies of its images and their variants, so `contents:sync` rebuilds them. The variants get new URLs, so Cloudflare's cache starts cold, and regenerating them takes a while on the Pi.

What can't be rebuilt:

- The articles are in the content repository on GitHub.
- The photos are in no repository: the only copies are on the Mac and, mirrored by `push-photos`, on the Pi. Nothing backs them up off-site yet.
- `deploy/.env` holds `APP_HOST` and `TUNNEL_TOKEN` (reissued from Cloudflare) and `SECRET_KEY_BASE`. Losing the secret only changes the variants' URLs, but keep a copy of the file in a password manager.
