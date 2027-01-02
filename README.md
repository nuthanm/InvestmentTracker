# My Investments

A free, always-on investment tracker. Built with Next.js + Neon Postgres.

Track FDs, mutual funds, stocks, gold, PPF, or any custom investment type.
Set goals, attach PDF documents, get reminders.

Public trust pages now live at `/`, `/privacy`, `/terms`, `/about`, `/resources`, and `/contact`.

---

## Main page preview

![Landing page](screenshots/00-landing-page-desktop.jpg)

---

## Recent updates (December 2026)

### Money to keep in each bank

- Home adds up unpaid contributions for the coming month by bank, with the date each is needed by. A plan with nothing due this month shows its next payment. It also lists the next 5 payments and maturities.
- "Paid from" on a monthly or yearly plan names the bank you pay from. Leave it empty when it is the plan's own bank. It is never sent to the view link. The app adds the column on first use (`db/migrations/2026-12-31-add-paid-from.sql`).

### Pay for a purchase from a savings balance

- One-time plans and gold, silver, fund and share purchases ask whether the money comes from savings. "From saved money" shows the balance now, the amount, and the balance left. The balance goes down by the full amount paid, including charges and GST. A purchase larger than the balance is refused.
- Entries with the same account name, bank and holder count as one balance, so a ₹50,800 bill can use several ₹10,000 entries, oldest first. "All savings together" covers a bill no single account can (`db/migrations/2027-01-01-cash-uses-many-balances.sql`, also applied on first use).
- Editing the purchase corrects the balance, and deleting it puts the money back. Deleting a plan that is already closed or matured puts nothing back. A savings balance can reach ₹0, and its page lists where the money went.
- Monthly and yearly instalments and gold scheme purchases do not lower a balance. The app adds the table on first use (`db/migrations/2026-12-31-add-cash-uses.sql`).

### Flexi RD

- An RD can be "Flexi RD, any amount": money goes in on any day, and each deposit earns interest from its own date to maturity. Add or delete deposits on the plan's page.
- A savings balance has "Move to a new flexi RD", or "Add to" one you already have. The amount leaves the balance and becomes a deposit. Deleting the deposit puts it back.

### A deduction day that differs from the opening date

- Monthly plans have an optional "Deducted on" day. The first payment stays on the opening date and later ones fall on that day of each following month (or the month's last day). Maturity does not change. The app adds the column on first use (`db/migrations/2026-12-31-add-debit-day.sql`).

### Choose what the view link shows

- Each investment and goal has a "Show on share link" switch when you add or edit it. Investments can also be switched from their own page.
- Account > Private view lists every plan and goal, can hide or show plans by account holder, type or tag, and previews the totals the link will show.
- Hidden plans are left out on the server, so the link's lists, counts, goals and Cash / Gold / Silver / Overall totals never include them. You still see everything when signed in.
- A goal also leaves the link when all its plans are hidden. The app adds the new columns on first use (`db/migrations/2026-12-29-hide-from-share.sql`).

### Hide settings also apply to PDF and CSV

- Anything hidden from the view link is now left out of the PDF report and the CSV too, with its payments, withdrawals and totals. The report page says how many plans and goals were left out.
- The overall Wealth goal has its own "Show on share link and exports" setting, like the gold and silver goals. It starts hidden (`db/migrations/2027-01-02-wealth-goal-on-share.sql`, also applied on first use).

### Take money out while a plan stays active

- Any plan held as cash (chit, RD, FD, PPF and similar) can record part or all of its money as withdrawn from its own page. The plan stays active and Home, goals and the view link count only what is left.
- For a chit already taken, withdrawals come out of the prize, not the instalments paid so far. Later instalments do not add to savings again.

### Move a plan to another goal

- On Goals, open a goal and drag one of its plans onto another goal. Both totals update at once, and Undo puts it back. The Move menu on each plan does the same on phones and with a keyboard.

### Past goals and why they were missed

- On Goals, **Past years** lists each goal under its year; open one to see its details and linked plans.
- A goal that was not reached can have a reason, which stays visible under it. The database column is added the first time a reason is saved (or run `db/migrations/2027-01-01-goal-missed-reason.sql`).

### Continue a past goal in the new year

- Under **Past years**, "Continue in" the current year opens the same goal again with its name, details, icon and tags. Check the target and date before saving. The past goal stays closed under its own year, and each goal can be continued once.
- Its plans stay with the past goal unless you choose to move the active ones, which takes their money out of the past total. The app adds the column on first use (`db/migrations/2027-01-01-goal-renewed-from.sql`).

### Group plans your way

- On Investments, "Group by" lists plans by account holder, nominee, tag, goal, bank or type, each with its total. It starts on account holder, and the last choice is remembered on that device. "No grouping (my own order)" shows one list that can be dragged into any order.

### Gold and silver totals by person and tag

- On Investments, choosing Gold or Silver shows the overall amount and weight, then a split by person (account holder) and by tag. Each tag heading also shows its weight. Amounts are what was paid, not today's market price.

### Gold and silver goals per person

- "Edit goal" on the Home gold or silver tile sets an overall target and a separate one for each person, with a tile each. A person's progress counts plans by account holder; the overall figure still counts every plan.
- Each of these goals can be put on the view link. They start hidden (`db/migrations/2026-12-29-metal-goals-by-person.sql`, also applied on first use).
- Paid dates on monthly and yearly payments can be corrected after they are marked paid.

---

## Earlier updates (November 2026)

### Design system foundation

- Plus Jakarta Sans is now self-hosted through `next/font` (no render-blocking Google Fonts `@import`, no font flash).
- One type scale: the old `text-[12px]` one-offs are `text-xs`, and `text-[11px]`/`text-[10px]` use a new `text-2xs` step in `tailwind.config.js`.
- New theme tokens in `app/theme.css`, each with light and dark values: `--ring` (focus ring), `--shadow-card` / `--shadow-pop` (elevation, also available as `shadow-card` / `shadow-pop` in Tailwind) and the goal-water colours.
- Cards, KPI tiles and the home hero share one soft elevation; clickable KPI tiles lift on hover; dialogs get a blurred backdrop; money figures use tabular digits.

### Dark mode fixes

- The landing page "See the product" section had a hard-coded cream background that hid its heading in dark mode.
- Goal "water" fills are deeper and less glossy in dark mode, so labels like "Child education 68%" stay readable on Home, Goals and the landing preview.
- Replaced hard-coded light colours (fund chart centre, market axis, dividers, trust strip and legal borders) with theme tokens.

### Home and app polish

- Home shows a shimmer skeleton shaped like the real layout while data loads; Investments and Goals use the same shimmer.
- The five KPI tiles split into balanced rows (3 + 2 on wide columns, 2 + 2 + 1 on phones), sized by the grid's own width via a container query. On phones the icon sits beside the label so tiles are shorter.
- "Overall goals" cards no longer wrap their labels or targets ("Overall Wealth" is now "Wealth").
- Portfolio Projection axis labels stay about 11px at any chart width, and the last date label is no longer clipped.
- The phone-only search icon no longer shows next to the search box on desktop.
- Allocation tanks share the row on phones instead of overflowing.
- Fixed "InvestmentSave as bank balance" running together on the investment page, and replaced text `›` with chevron icons on Account.

---

## Earlier updates (June 2026)

### Password reset and recovery

- Fixed malformed reset-password form JSX and restored confirm-password validation behavior.
- Replaced browser `alert()` after backup-code copy with in-app toast feedback.
- Updated signup backup-codes screen:
  - removed the `Print codes` action
  - aligned `Copy codes` and `Continue to security setup` in one row
  - matched button styles
  - adjusted width and no-wrap behavior so labels stay clean
- Improved forgot-password network error copy:
  - shows a meaningful message when API is unreachable instead of generic `Failed to fetch`
- Improved backup-code API messaging:
  - `already used` returns a dedicated message
  - invalid/not-found code returns a clear backup-code-specific error

### MFA reliability and labeling

- Fixed MFA otpauth URI generation to prevent `InvestmentTracker: undefined` labels.
- Corrected `otplib` URI field usage (`label`), ensuring authenticator apps receive the intended account label.
- Sanitized account-label source values (`undefined`/`null`/empty handling) before MFA URI generation.
- Standardized current label behavior to use plain email where available.

### MFA UX and responsive modal improvements

- Added a structured in-app guide for deleting and recreating authenticator entries in:
  - Account MFA setup modal
  - Onboarding security MFA step
- Redesigned Account MFA setup modal layout:
  - app list and QR/manual code shown side-by-side on larger screens
  - stacked layout on smaller screens
  - viewport-safe max height with internal scroll for short displays
  - improved spacing and typography across mobile/tablet/laptop/desktop

### General UI consistency

- Added global toaster mounting in app layout for consistent in-app notification rendering.
- Sanitized account identifier display in account UI to avoid showing literal `undefined` / `null`.

---

## Screenshots

| Login | Dashboard | Add investment |
|-------|-----------|----------------|
| ![Login](screenshots/16-login.png) | ![Dashboard](screenshots/13-home-dashboard.png) | ![Add investment](screenshots/10-new-investment-filled.png) |

| Goals | Investments list | Account |
|-------|-----------------|---------|
| ![Goals](screenshots/08-goals-list.png) | ![Investments](screenshots/11-investments-list.png) | ![Account](screenshots/15-account.png) |

---

## Getting started

### 1. Install

```bash
npm install
```

### 2. Set up the database

You already have a Neon project. Pick one (existing or a new one), then:

1. Open your Neon console at https://console.neon.tech
2. Go to **SQL Editor**
3. Paste the contents of `db/schema.sql` and run it
4. Go to **Connection Details** and copy the **pooled** connection string

### 3. Configure environment

Copy the example file and fill in your values:

```bash
cp .env.example .env.local
```

Edit `.env.local`:

```
DATABASE_URL=postgresql://...your-neon-pooled-url-with-sslmode=require
SESSION_SECRET=your-64-char-random-hex
```

Generate `SESSION_SECRET` using any one method:

```bash
# OpenSSL
openssl rand -hex 32

# Node.js (works if Node is installed)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# PowerShell (Windows, no OpenSSL needed)
powershell -Command "$b=New-Object byte[] 32; [System.Security.Cryptography.RNGCryptoServiceProvider]::Create().GetBytes($b); ($b|% { $_.ToString('x2') }) -join ''"
```

### 4. Run locally

```bash
npm run dev
```

Open http://localhost:3000

### 5. Deploy free on Vercel

```bash
npm i -g vercel
vercel
```

When prompted, paste the same `DATABASE_URL` and `SESSION_SECRET`.
Or set them in the Vercel dashboard under Project Settings → Environment Variables.

That's it — your app is live at `your-project.vercel.app`, free forever.

---

## Fork it for yourself

1. **Fork** this repo on GitHub (top-right "Fork" button), then clone your fork:

   ```bash
   git clone https://github.com/YOUR_USERNAME/InvestmentTracker.git
   cd InvestmentTracker
   npm install
   ```

2. **Create a Neon database** at https://console.neon.tech (free tier is enough).
   Run `db/schema.sql` in the Neon SQL editor to create all tables.

3. **Create `.env.local`** from the example:

   ```bash
   cp .env.example .env.local
   ```

   Fill in `DATABASE_URL` (pooled connection string from Neon) and a random `SESSION_SECRET`:

   ```bash
  # generate a strong secret (choose one)
  openssl rand -hex 32
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  powershell -Command "$b=New-Object byte[] 32; [System.Security.Cryptography.RNGCryptoServiceProvider]::Create().GetBytes($b); ($b|% { $_.ToString('x2') }) -join ''"
   ```

4. **Run locally** to verify everything works:

   ```bash
   npm run dev     # http://localhost:3000
   ```

5. **Deploy** to Vercel for free — link your forked repo in the Vercel dashboard and add
   the two environment variables (`DATABASE_URL`, `SESSION_SECRET`) under Project Settings →
   Environment Variables.

### Optional customisations

| What | Where |
|------|-------|
| App name shown in the sidebar | `components/Shell.js` — change `"My Investments"` |
| Page `<title>` tag | `app/layout.js` — update `metadata.title` |
| Add a new investment type | `lib/format.js` → `TYPE_META`, then `app/investments/new/NewInvestmentClient.js` → `TYPES` array |
| Currency symbol | `lib/format.js` → `inr()` / `inrShort()` — swap `₹` for your symbol |
| Colour scheme | `tailwind.config.js` — the design uses mint/sky/ember/honey/plum palettes |

---

## Re-running screenshots

The script `scripts/take-screenshots.js` drives a real browser through the full app
flow and saves 16 app-flow PNGs to `screenshots/`. Run it whenever you make UI changes:

```bash
# one-time setup (skip if already done)
npm install -D playwright
npx playwright install chromium

# start the dev server in one terminal
npm run dev

# capture all screenshots in another terminal
node scripts/take-screenshots.js
```

To refresh the landing page screenshots used at the top of this README (the hero
`00-landing-page-desktop.jpg` at 1440x900, light mode, plus the full-page `00-landing-page.png`):

```bash
node scripts/capture-landing-desktop.js
```

It uses the installed Microsoft Edge by default; set `BROWSER_CHANNEL=chrome` to use Chrome instead.
The landing page only shows sample figures, so no account data ends up in these images.

The script creates a fresh demo user with a timestamp-based mobile number each run,
so there are no conflicts with existing data. Screenshots are saved to `screenshots/`
and the filenames are numbered in flow order.

---

## What's inside

```
app/
  api/                  → REST endpoints (auth, goals, investments, notifications)
  page.js               → public landing page (SEO + trust links)
  privacy/terms/about   → legal and trust pages
  resources/contact     → discoverability and support pages
  robots.js/sitemap.js  → crawl directives and index map
  login/                → email + password sign-in
  forgot-password/      → password reset request screen
  reset-password/       → password reset completion screen
  signup/               → name + email + strong password + legal acceptance
  home/                 → dashboard with empty state, portfolio, goals, recent
  goals/                → list + new goal (name + amount required, date optional)
  investments/          → list, new (with all required fields), detail with PDF viewer
  notifications/        → reminders with mark-read and mark-all
  account/              → edit name, change password, sign out
components/
  Shell.js              → bottom nav (mobile) + sidebar (desktop), bell badge
  PinInput.js           → legacy PIN entry component (kept for backward compatibility)
lib/
  db.js                 → Neon client
  auth.js               → password hashing/validation, sessions, email helpers
  security.js           → MFA/reset tokens + security event logging helpers
  format.js             → ₹ formatting, maturity calculator, type metadata
db/
  schema.sql            → Postgres tables (run once in Neon)
  migrations/           → incremental upgrade scripts for production databases
scripts/
  take-screenshots.js   → Playwright script that captures the full app flow
```

## Compliance and launch notes

- This app is a personal finance tracking tool, not financial advice.
- No special government approval is typically required for this scope alone, but legal review is required before adding regulated features (advisory, lending, brokerage, custody).
- If you collect personal data, keep Privacy Policy and Terms publicly accessible and linked from signup/login.
- Run migration `db/migrations/2026-06-28-add-legal-acceptance-to-users.sql` to store policy acceptance timestamp.
- Run migration `db/migrations/2026-06-28-auth-hardening-email-password.sql` before enabling new login/signup in production.
- Run migration `db/migrations/2026-06-28-add-mfa-reset-and-security-events.sql` before enabling MFA and password reset in production.
- If you already ran the auth-hardening migration before latest changes, run `db/migrations/2026-06-28-add-recovery-key-hash.sql` as a follow-up patch.
- Legacy login is removed; use Account -> Sync legacy mobile data for one-time migration from old mobile+PIN accounts.
- Password recovery uses internal recovery keys (no paid email/SMS integration required).

## SEO and AdSense readiness notes

- Public pages are indexable; authenticated routes are blocked in `robots.txt`.
- `sitemap.xml` includes only public pages.
- Ads should stay on public informational pages only; avoid ad placements inside authenticated financial workflows.
- Maintain original, useful content in `/resources` to improve AdSense approval chances.

## Adding more investment types

Open `lib/format.js`, add a new entry to `TYPE_META`:

```js
RD: { label: 'Recurring Deposit', short: 'RD', tone: 'sky' },
```

Then in `app/investments/new/NewInvestmentClient.js` add `'RD'` to the `TYPES` array.
That's the only change. No schema migration needed because the database stores `type_code` as text.

## Free-tier notes

- Neon free tier: 0.5 GB storage, auto-suspends after inactivity but resumes in ~300ms
- Vercel free tier: unlimited static + 100 GB-hours serverless functions/month
- PDFs are stored as base64 in the database (5 MB cap per file). For higher volumes,
  switch the `data_url` field to point to Cloudflare R2 or Supabase Storage.
