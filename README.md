# بصمة فن | BASMAT FAN

An Arabic, right-to-left digital art museum for مدارس الابتكارية الأهلية. The workspace is an npm monorepo with a Next.js public site, a NestJS REST API, shared TypeScript contracts, Prisma/PostgreSQL persistence, and Cloudinary media storage.

## What is included

- Illustrated single-screen Arabic homepage with school/company marks, teacher portrait, visitor counter, feedback, and a button opening the full-screen gallery. The gallery groups works into four sections (مرسم الحضور، مرسم عن بُعد، معرض الإبداع، نبض الفن), shown as a row of tiles below the display with the current section highlighted.
- The gallery opens with a three-second school-logo transition and filterable artwork slideshow. Feedback appears immediately and administrators can hide or delete it; the visitor carousel fetches ten entries per page and advances every 2.5 seconds, pausing for interaction or reduced-motion preferences. Each homepage load increments a persistent visit counter.
- A seven-second cinematic welcome plays once per browser session, can be skipped, and can be replayed from **أدوات المعرض**. Reduced-motion preferences show the composition without animation.
- A one-time feedback invitation pops up 10 seconds after the intro ends, or 20 seconds after entering the gallery (whichever comes first), waiting for any open dialog to close; the visitor can submit an opinion or skip it, and it does not reappear in the same session.
- Installable progressive web app (install from the browser menu), with an offline connection notice; live gallery content still requires an internet connection.
- Searchable, published-only public gallery starts with remote works, displays each artwork for 3 seconds with a progress bar and previous/next arrow buttons, and moves through populated categories with server-backed pagination. Upcoming artwork images and the next page are preloaded where available; the neighboring frames, swipes, and keyboard arrows move one work at a time. Artwork details and student privacy labels remain available; the tools menu can pause the slideshow, which also pauses for dialogs, hidden tabs, and reduced-motion preferences.
- Teacher area at `/admin`: the menu icon on the homepage shows only **تسجيل الدخول**. Signing in keeps the teacher signed in on that device for 180 days. When the app is reopened, the teacher types the quick-access code (`ADMIN_QUICK_PIN`, default `2026`) in four boxes that advance automatically; the server checks the code against the saved session. **الدخول بكلمة المرور** falls back to the full login, and signing out removes the device's notifications.
- The final section, نبض الفن, can hold art quotes as well as photos: in the admin choose **اقتباس فني**, type the quote and its author, and the gallery shows it as a styled quote card (6 seconds instead of 3).
- Teacher notifications for every gallery visit (with the running visitor count) and every new visitor comment, in Arabic. While the teacher page is open they arrive live over a WebSocket (`/api/realtime`), which accepts only a single-use 30-second ticket issued to a signed-in teacher, checks the Origin against `WEB_ORIGIN`, uses ping/pong heartbeats, and reconnects with backoff. The bell in the teacher header opens a panel showing whether phone, in-page and email alerts are active, with buttons to turn notifications on, send a test notification, or turn them off on that device. The panel also keeps a saved log of every alert (visits and comments) with its exact date and time, loaded by infinite scroll; live alerts are added to the top as they arrive. After the teacher allows notifications, Web Push (VAPID) delivers them when the app is closed; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and optionally `VAPID_SUBJECT` (defaults to `mailto:TEACHER_EMAIL`, then `ADMIN_EMAIL`) on the API. The same events are emailed to `TEACHER_EMAIL` through Resend's HTTPS API (`RESEND_API_KEY`; Render's free plan blocks SMTP). Resend's free plan allows 100 emails a day. On iPhone, push works only after adding the site to the Home Screen (iOS 16.4+).
- Separate `/admin` area for signing in and adding, editing, or deleting a category's artwork with text, a photo, and a display order.
- NestJS API with request validation, Swagger docs, Helmet, CORS allow-list, rate limiting, Argon2 admin password hashes, short-lived JWT in an HttpOnly cookie, role checks, and Cloudinary uploads.
- PostgreSQL schema, Prisma seed, Neon pooled runtime URL and direct migration URL support, and conventional Node deployment configuration.

The National Day scene incorporates the Saudi flag's white emblem from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Flag_of_Saudi_Arabia.svg), marked there as public domain. Official insignia may be subject to non-copyright restrictions.

## Requirements

- Node.js 20.11 or newer
- npm 10+
- PostgreSQL / Neon database
- Cloudinary account for persistent uploads

## Local setup

1. Copy the root `.env.example` to `.env`. Set Neon `DATABASE_URL` (pooled) and `DIRECT_URL` (direct), a random `JWT_SECRET` of at least 32 characters, and the admin bootstrap credentials. Configure Cloudinary before uploading any media.
2. Copy `apps/web/.env.example` to `apps/web/.env.local` and set `NEXT_PUBLIC_API_URL` for the local API.
3. Install and prepare the workspace:

   ```sh
   npm install
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

4. Start both applications:

   ```sh
   npm run dev
   ```

   The Next.js site is at `http://localhost:3000`, the API at `http://localhost:4000/api`, and OpenAPI docs at `http://localhost:4000/api/docs`.
5. Sign in at `/admin` with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. There is no public registration. Seeding requires an administrator password with at least 12 characters.

The API reads the root environment file when started from this workspace. Next.js reads its app-local `.env.local`. On independent deployments, configure the same variables in each service. `NEXT_PUBLIC_API_URL` is the web app's public API base URL.

## Installing the app

On the production HTTPS site, open **أدوات المعرض** and choose **تثبيت التطبيق**, or use the browser's install option. On iOS, use Safari's Share menu and choose **Add to Home Screen**. Installation and service worker registration require HTTPS (or localhost); the service worker is enabled only in production builds. When offline, the app shows a connection notice instead of caching private data or stale gallery results.

The installed app is named **MR Ghailene** and uses the teacher's photograph for its icon. Browsers and operating systems control when an existing installation updates its name and icon; if they remain unchanged, remove the old installation and install it again.

## Database and migrations

The Prisma schema is `apps/api/prisma/schema.prisma`. Runtime queries use `DATABASE_URL`; Prisma migrations use `DIRECT_URL`. The initial migration enables PostgreSQL `pg_trgm` indexes for substring search. Run `npm run db:migrate` to apply reviewed migrations and `npm run db:seed` to create the initial admin, settings row, and categories. Seeding does not change an existing administrator's password or reactivate a disabled account.

Apply the artwork display-order migration before deploying the updated API. Lower order numbers appear first; works without an assigned order follow them using the previous featured/date ordering. Existing student attribution and other artwork details are preserved when editing. New works added through the simplified admin are published immediately and do not require a student record.

The four-sections migration merges the original nine categories into مرسم الحضور (`onsite`), مرسم عن بُعد (`remote`), نبض الفن (`pulse`) and معرض الإبداع (`creativity`); it moves every artwork and then deletes the old categories.

Apply the visitor-feedback migration before deploying the updated API. Feedback is public immediately; the authenticated admin can hide, republish, or delete it. The counter records homepage loads, not unique visitors.

For schema changes during development, use Prisma Migrate to create and review migration SQL, then commit the resulting migration directory. Never run `db push` against production.

## Uploads and privacy

The API accepts JPEG, PNG, WebP, MP4, and WebM files through the authenticated `/api/admin/media/upload` endpoint. Files go to Cloudinary; images are limited to 10 MB, video to 50 MB. Artwork metadata and Cloudinary public IDs are stored in PostgreSQL. Deleting an artwork removes associated Cloudinary media and database records. Cloudinary credentials are server-only.

In the admin, selecting a photo previews it and compresses it in the browser (targeting at most 2048 pixels on its longest side) before uploading it and saving the artwork. If compression would increase the file size, the original is used. If the upload fails, retry it before saving. An uploaded photo that is replaced or abandoned before saving remains in Cloudinary and can be removed from its media library.

If Cloudinary reports `Invalid Signature`, check that Render's `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` belong to the same Cloudinary product environment, then restart or redeploy the API. Rotate any secret that has been disclosed and enter its replacement directly in Render.

Set a student's `anonymous` flag when their published artwork must not expose their full name. Public API queries include only `PUBLISHED` artwork and return the anonymous label when that flag is enabled. Confirm school consent requirements before publishing student work, photos, or identifying information.

## Deployment

Deploy the web and API as separate services; a Next.js Vercel deployment does not host this NestJS API.

### Web (Vercel)

1. Import the repository in Vercel. Select `apps/web` as the project root and enable access to files outside the root directory for this monorepo. [`apps/web/vercel.json`](./apps/web/vercel.json) builds the shared types before the web app.
2. Set `NEXT_PUBLIC_API_URL` to the deployed API base ending in `/api`. Production browser requests use the same-origin `/api` proxy configured by Next.js, avoiding third-party cookie restrictions; redeploy after changing this variable.
3. Set `WEB_ORIGIN` on the API to the public web origin. For multiple origins, use a comma-separated allow-list.
4. Build using the monorepo install context. The shared workspace package must be built before the web production build (`npm run build -w @basmat-fan/shared`, then `npm run build -w @basmat-fan/web`).

### API (Node host / Railway / Render)

1. Create a persistent Node.js service from the repository root using `apps/api/Dockerfile`, or the commands `npm install`, `npm run db:generate -w @basmat-fan/api`, `npm run build -w @basmat-fan/shared`, and `npm run build -w @basmat-fan/api`. On Railway, select the Dockerfile builder and set the Dockerfile path to `apps/api/Dockerfile`. The API listens on Railway's `PORT` when set, otherwise `API_PORT` or 4000. Railway's legacy `railway.toml` config-as-code support is scheduled to end on 2026-12-01, so configure these settings in the service dashboard or migrate to Railway's current infrastructure-as-code mechanism.
2. Start with `npm run start -w @basmat-fan/api`.
3. Configure `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `WEB_ORIGIN`, `API_PORT`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and all three Cloudinary credentials.
4. The Docker startup runs `npm run db:migrate`, then runs the seed when both `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set. Set them in the host's secret environment variables for the first deployment; never commit them. Existing administrators are not overwritten. Remove the bootstrap variables afterwards. If using the non-Docker start command, run migrations and the seed as controlled release/one-off jobs instead. Expose `/api/health` for health checks.
5. Configure `WEB_ORIGIN` for the deployed web URL. When web and API are on separate sites, the admin cookie uses `SameSite=None; Secure`; both services must be HTTPS.
6. Keep `WEB_ORIGIN` set to the exact frontend origin even when using the proxy: the API validates the browser's `Origin` on state-changing requests. Configure the proxy destination through `NEXT_PUBLIC_API_URL` and use HTTPS in production.

If login reports `Request origin is not allowed`, set `WEB_ORIGIN` in the API host's environment to the exact browser origin, for example `https://mrghailenekhezami.vercel.app` (no trailing slash or path), then redeploy the API. Separate multiple trusted frontend origins with commas. A `401` from the session endpoint before login simply means there is no authenticated session.

Do not commit environment files or credentials. If a Cloudinary API secret has been exposed, rotate it in Cloudinary and enter the replacement directly in the API host's secret variables.

## Useful commands

```sh
npm run typecheck
npm run build
npm run db:generate
npm run db:migrate
npm run db:seed
```

`npm run build` builds the shared package, API, and web application in order. External Neon and Cloudinary services and credentials are required to exercise database-backed and upload flows; the public homepage reports an API connection issue rather than presenting local mock artwork when the API is unavailable.

## Project layout

```text
apps/
  api/      NestJS REST API, Prisma schema/seed, Cloudinary integration
  web/      Next.js App Router public site and admin CMS
packages/
  shared/   Shared public API types
```
