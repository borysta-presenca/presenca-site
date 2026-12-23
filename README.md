# presenca.borysta.com

The public website of Presença, the smart schedule with an AI assistant by Borysta. The home page in Brazilian Portuguese, English and Spanish, a page with all questions and two legal pages: no build step, no framework, no third-party requests, no cookies.

## What is here

| Path | What it is |
| --- | --- |
| `index.html` | The home page (redesign of 23.12.2026): white top bar with the language switch, the hero with the access form, a navy stage with the week calendar of the platform and a running conversation in a phone, 19:30 at the front desk without and with Presença as a slider, the views of front desk, professional and management, four features with the screens of the platform and four short facts with the payment methods, who it is for with five photographs, six questions with the link to all questions, the closing with the access form, and the footer with the contact block and the legal pages |
| `en.html`, `es.html` | The home page in English and Spanish. Both are translations of `index.html` and must change together with it; `en.html` uses the English screens in `assets/img/tela/en/` |
| `duvidas.html` | All questions (the six of the home page and eight more), with the top bar and footer of the home page, in Portuguese |
| `politica-de-privacidade.html`, `termos-de-uso.html` | Privacy policy (V3.0, final) and Terms of Use / Order / DPA (V3.0, carrying a temporary draft notice until final legal review), linked in the footer of every page and listed in `sitemap.xml`. Their texts are unchanged; they load `assets/legal.css` |
| `assets/site.css` | All styles of the home pages and the questions page. Colours are tokens at the top, the parts follow in the order of the page, depth and motion come last |
| `assets/legal.css` | The styles of the two legal pages: the stylesheet of the page before the redesign, kept as it was so the legal pages look and read as before |
| `assets/init.js` | Pre-paint `.js` class toggle (strict CSP `script-src 'self'`) and automatic redirect of legacy root hash URLs (`/#/login`, `/#/convite/...`) to `/app/#/...` |
| `assets/site.js` | The living parts: the menu for narrow windows, the mark on the menu for the section in view, the conversation in the phone, the slider between without and with, the tabs, the features whose picture follows the text, the full-size view of a screen, the access forms and the referral code. The page reads and works without it |
| `assets/fonts/` | Figtree 400 to 800 as woff2, self-hosted (no Google Fonts, no visitor data leaves the site) |
| `assets/img/tela/` | Screens of the platform, taken from the demo clinic of the app (build of 14.12.2026) as WebP: the week calendar (2200 × 1375 px and a crop for phones), seven screens at 1800 × 1125 px and the professional's day on a phone (780 × 1688 px); `en/` holds the same screens with the app set to English |
| `assets/img/foto/` | Five photographs of the segments (Pexels licence) and the front desk picture of the closing |
| `assets/logo/` | Presença mark (navy and white), Borysta wordmark, favicon |
| `tools/serve.mjs` | Local preview: `node tools/serve.mjs 8766` then open http://127.0.0.1:8766 |
| `tools/check-prod-readiness.mjs` | LGPD & production readiness gate (`node tools/check-prod-readiness.mjs`): verifies official corporate data, plans and DPO contact on every branch, and blocks merges to `main` while `LGPD-01` legal placeholders or non-production app URLs remain. Since the redesign it also checks `en.html` and `es.html` |
| `tools/photos.py`, `tools/cutout.swift`, `tools/encode.swift`, `tools/rede.py` | Picture and film tools of the page before the redesign; the new page does not use their output |
| `CNAME`, `robots.txt`, `sitemap.xml` | GitHub Pages domain and the two files search engines ask for |

## The links into the app

"Entrar" and "Criar conta" lead to the app's own screens mounted under `/app/` (`/app/#/login` and `/app/#/cadastro`), allowing the Landing Page to answer at `/` on the same domain without colliding with SPA hash routes. The app address appears in `index.html`, `duvidas.html`, `llms.txt`, `llms-full.txt` and `.well-known/ai-plugin.json`:
- `develop` points to `https://dev.presenca.borysta.com/app/...`
- `homol` points to `https://staging.presenca.borysta.com/app/...`
- `main` points to `https://presenca.borysta.com/app/...` (`tools/check-prod-readiness.mjs` enforces environment isolation automatically across `develop`, `homol`, and `main`).

All "Entrar" buttons lead straight to the application's single login screen (`/app/#/login`), and the sign-up card in the hero opens the application's sign-up screen (`/app/#/cadastro`). The real sign-in and sign-up stay exclusively in the app.

## Deploying (Terraform + S3 + GitHub Actions OIDC)

Infrastructure is managed via Terraform in `infra/terraform/` (`environments/dev` in `us-east-1`, `environments/staging` and `environments/prod` in `sa-east-1`), mirroring the `presenca` monorepo:
- **Dev (`develop` → `https://dev.presenca.borysta.com`):** `.github/workflows/ci.yml` (`deploy-dev`) syncs static assets via OIDC to private bucket `presenca-site-dev-351495784017` and refreshes `/opt/presenca/site` on the Dev EC2 Caddy proxy via AWS SSM. The Landing Page at `/` is public (no Basic Auth); `/app/*` prompts Basic Auth.
- **Homologação / Staging (`homol` → `https://staging.presenca.borysta.com`):** `.github/workflows/ci.yml` (`deploy-staging`) syncs static assets via OIDC to private bucket `presenca-site-staging-351495784017` (served directly by CloudFront `E1GAPGNQ6UKBMG` via Origin Access Control with HTTP 206 Range support for Safari hero MP4 videos) and invalidates CloudFront cache. The Landing Page at `/` is public; `/app/*` prompts Basic Auth.
- **Production (`main` → `https://presenca.borysta.com`):** `.github/workflows/ci.yml` (`deploy-production`) syncs static assets via OIDC to private bucket `presenca-site-prod-351495784017` and invalidates the Production CloudFront distribution (`presenca.borysta.com`).

## Rules the page follows

- Presença colours: navy `#02152B` and `#042B54` as ink and dark fields, a light tone `#F1F5F9` for panels, green `#39C526` for the main buttons (navy text) and the marks. One typeface, Figtree.
- The look of the redesign was approved for this page on 22.12.2026 and departs from the earlier house list on purpose: the navy fields carry a soft gradient, screens and devices stand with a shadow, and the green button has a glow. There are still no icons, no labels above headings, no step numbers and no lines of 1 px.
- Every headline fits two lines at 1440, 768 and 390 px, running text is 16 to 20 px, nothing is smaller than 14 px apart from the drawn phone.
- Motion: the conversation in the phone plays once and can be repeated; calendar and phone arrive one after the other and drift slightly on scroll; the slider performs its change once; the picture of the features follows the text in both scroll directions; headings, texts and pictures rise once as they come into view; buttons and screens lift under the pointer. Only `transform`, `opacity` and `clip-path` move, apart from two small marks. With `prefers-reduced-motion` everything stands at once, and without the script nothing is hidden.
- Content is never hidden when scripts fail: without the script both sides of the comparison, all three views and all four features stand one below the other, and "Entrar" leads straight to the app.
- The screens come from the demo clinic of the app. Since 22.12.2026 the page carries no notes about demo data or example pictures. No customer names, no testimonials, no prices.
- "WhatsApp" is not named on `index.html` and `duvidas.html`: the gate still enforces "mensagens". Meta's approval was reported on 17.12.2026; lifting the rule is a decision for the owners of the gate.

## Pending cleanups

- Remove the temporary draft notice on `termos-de-uso.html` once legal review of Terms/DPA/Order 3.0 closes (updating hashes if any clause changes). The time-boxed `LGPD-01` exception in `tools/check-prod-readiness.mjs` ended on 14.12.2026, so the gate blocks every merge to `main` until then.
- Decide on naming "WhatsApp" (see above); the sentence in the hero stage then changes in all three languages.
- `en.html` and `es.html` are written by hand from `index.html` with a string table that lives outside this repository; moving that tool into `tools/` is open.
- No longer used since the redesign, kept until their removal is approved: `assets/video/` (hero film), the pictures directly in `assets/img/`, the screens in `assets/img/app/`, `assets/logo/presenca-navy.svg`, and the tools named above. Kept from earlier rounds: `assets/img/marca-*.jpg`, `assets/img/medica-*.webp`, `assets/img/rede.svg`, `assets/img/faixa.jpg`, `recepcao.jpg`, `mundo-*.jpg` and `assets/img/app/passo-*.webp`.
