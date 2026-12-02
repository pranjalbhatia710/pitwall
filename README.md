# pitwall

Your own Rocket Money. Open source, self-hosted, and free to run.

- **Bank sync** through Plaid (read-only), every morning
- **Three tabs**: Home (today, in three lines and one next move), Spending (where it went), Money (your goal)
- **One week line**: each Mon–Sun against what comes in each week, or a line you set. Going past it means savings paid for the rest
- **One next move** at a time, the same on Home and in the email: reconnect a bank, low cash, money ready to put away (with the math shown on Money), a subscription problem, charges to look over
- **Subscriptions** found from repeating charges, with price-hike and "charged after you cancelled" flags
- **Trips**: what a trip really cost, including flights booked ahead and anything paid another way
- **Morning email** with the same lines as Home

Why it works the way it does: [docs/why.md](docs/why.md).

## What it costs

| Piece | Plan | Cost |
|---|---|---|
| Vercel (hosting + daily cron) | Hobby | $0 |
| Neon (Postgres) | Free, no card | $0 |
| Plaid (bank data) | Trial, up to 10 bank connections | $0 |
| Resend (email) | Free, 100/day | $0 |

## Setup (about 15 minutes)

1. **Code:** push this repo to your GitHub.
2. **Vercel:** Add New → Project → import the repo. Let the first deploy run (it skips the database step).
3. **Database:** in the Vercel project, Storage → Create → **Neon** (free). This sets `DATABASE_URL`.
4. **Plaid:** sign up at dashboard.plaid.com, apply for the **Trial plan**, then Developers → Keys.
   Set `PLAID_CLIENT_ID`, `PLAID_SECRET` (the Production one) and `PLAID_ENV=production`.
5. **Email (optional):** sign up at resend.com **with the address you want the email at**, create an API key.
   Set `RESEND_API_KEY` and `DIGEST_TO`. Until you verify a domain, Resend only delivers to that sign-up address.
6. **Secrets:** set `APP_PASSWORD` (what you type to log in), and `APP_SECRET` and `CRON_SECRET`
   to two different long random strings (`openssl rand -base64 32`). Set `APP_URL` to your Vercel URL.
7. **Redeploy** (Deployments → ⋯ → Redeploy). The build creates the tables.
8. Open the app, log in, **Banks → Connect a bank**. You log in to your bank inside Plaid's window; pitwall only gets a token, stored encrypted.

Every bank connection counts toward the Trial plan's 10, even if you delete it later. Connect each bank once.
Never change `APP_SECRET` after connecting banks, or the stored tokens can't be read.

The cron in `vercel.json` runs once a day at 12:00 UTC (Hobby fires it sometime in that hour): it syncs every bank and sends the email.

All settings are listed in [.env.example](.env.example).

## Security

- Everything except the login page needs your session; pages, server actions and API routes each check it.
- Login: 5 wrong tries per IP in 15 minutes locks that IP out (100 in total across IPs).
- Bank tokens are encrypted with AES-256-GCM. Transactions themselves sit in your own Postgres.
- Only production builds migrate the database. Give your secrets to the Production environment only.
- Pages send a strict Content-Security-Policy, no framing, no referrer.

**Rotation runbook**

| To… | Change | Effect |
|---|---|---|
| Log out every device | `SESSION_SECRET` (or `APP_PASSWORD`) | Everyone signs in again |
| Replace a leaked Plaid secret | Rotate it in the Plaid dashboard, paste into `PLAID_SECRET` | Banks stay connected |
| Replace a leaked cron secret | `CRON_SECRET` | Next cron uses the new one |
| `APP_SECRET` | Don't, unless you'll reconnect every bank | Stored tokens become unreadable |

## Run locally

```bash
cp .env.example .env.local   # use PLAID_ENV=sandbox and your Sandbox secret
npm install
npm run db:migrate
npm run dev
```

In Sandbox, connect any bank with username `user_good` and password `pass_good`.

## How the numbers work

- **Spending** excludes moves between your own accounts, card payments and income. Refunds reduce it.
- **Venmo / Zelle with friends** counts: paying a friend back is spending, being paid back offsets it. Cash-outs to your own bank don't count.
- Any transaction can be recategorized or excluded from Spending.
- **Subscriptions** need repeat charges at a steady interval and a steady amount (2 near-identical charges for monthly/yearly, otherwise 3+).
- **Food tab**: food spending week by week (Mon–Sun) and place by place for the term; friends paying you back for food come off the place and week they paid for.
- **Categories you set**: "School costs" (counts with tuition, e.g. a required student health plan) and "Yearly bills" (a once-a-year bill, kept out of misc).
- **Everything out**: each month (and each term) as one total, split into your school, rent and utilities, and everything else (travel, food, misc). Home shows the month in one line.
- **Money tab**: how much is in savings and how much of it is sitting idle (not earning interest), plus what's ready to move.
- **Semester tab**: plain totals for the term (`SCHOOL_TERMS`), a whole-lease sticky note (`LEASE_TERMS`), (Fall = Aug–Dec): pay earned, paid to your school (`SCHOOL_NAME`), rent and utilities, and travel (flights, hotels, rides, trip costs paid another way). Anything the bank doesn't show can be typed in.
- **Rent and utilities** (Semester tab): every payment to your landlord (`HOUSING_PAYEES`) by month, split into rent and utilities. Add a utility bill from your email and it shows as owed until a matching payment arrives; a late or nearly-due bill becomes the next move.
- **Trips** include everything dated inside the trip plus anything you tag (like a flight booked earlier). Out-of-state, in-person charges are flagged as possible trips (`HOME_REGION`).

## Stack

Next.js 16 · Drizzle + Postgres · Plaid · Resend · Vitest. Tests: `npm test`.

## License

MIT
