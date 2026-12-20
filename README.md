# 91kitchen

Landing page and installable app (PWA) for 91kitchen: homely breakfast, booked the night before.

| | Branch | URL |
|---|---|---|
| Production | `main` | https://urperfectdude.github.io/91kitchen/ |
| Development | `dev` | https://urperfectdude.github.io/91kitchen/dev/ |

The app is at `app/` under either URL. It is a front-end preview: orders, payments, chef sign-in and refunds are simulated and stored only in the visitor's browser.

## Run it

Needs Node 22 or newer.

```sh
npm ci
npm run dev        # builds and serves http://localhost:4191/91kitchen/
npx playwright install chromium   # once
npm test           # end-to-end, offline and accessibility tests
```

After editing `site/`, run `npm run dev` again.

## Release

1. Branch from `dev` and open a pull request into `dev`. CI builds and tests it.
2. Merging deploys to the development URL.
3. Open a pull request from `dev` into `main`. Merging deploys to production.

Each deploy publishes the newest commit on `main` and on `dev` that passed CI, then checks that the live site serves them. To roll back, revert the commit on `main`.

## Where things are

- `site/js/dishes.js`: dishes, prices and nutrition, used by both the landing page and the app
- `site/index.html`, `site/css/landing.css`, `site/js/landing.js`: landing page
- `site/app/`: the app (customer, chef, admin and brand views)
- `site/sw.js`, `site/manifest.webmanifest`: offline support and installation
- `scripts/build.mjs`: fills in the templates and writes `dist/`

Fonts are Figtree and Kalam, under the SIL Open Font License (`site/fonts/OFL.txt`).
