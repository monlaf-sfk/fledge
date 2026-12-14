# Fledge backend

Seeds a Fledge Supabase project with startup cards and schedules background product
activity so the feed, matches, chat and PostHog dashboards stay populated.

Runs on the **anon key only**. Every managed account is a normal user: sign-up through
the Auth API, then writes through RLS exactly like the web app. No service-role key,
nothing that bypasses row-level security.

## What a run does

`tick` (one Vercel cron invocation) seeds a few accounts and their initial activity:

1. Logs in (or creates) the `orchestrator@<domain>` investor account.
2. Reads the public card tables to see which projects are already seeded.
3. Creates an investor account when the founder/investor ratio drops below 3:1.
4. Creates `SEED_DAILY_COUNT` founder accounts, each with a startup card built from the dataset.
5. Records browsing: `card_viewed` for a few investor and founder cards.
6. Founder ↔ investor: the founder and the orchestrator press Interested on each other;
   the database trigger creates the match.
7. Founder ↔ founder: the new founder and an earlier seeded founder press Interested on
   each other's cards.
8. Investor ↔ investor: the orchestrator and a fresh investor press Interested on each
   other.
9. One-sided likes: an investor likes the new startup and a founder likes the fresh
   investor, without a reciprocal swipe. This fills the `/likes` page.
10. Sends two messages in every match.
11. Casts one Startup Battle vote.

Events follow the web app (`src/lib/track.ts`). The internal `events` table gets the
same names `track()` writes (`signup_completed`, `card_viewed`, `card_action`, …). PostHog
gets the spec product events `productEvent()` sends, with the same properties:
`registration_completed`, `profile_viewed`, `profile_saved` / `profile_interested` /
`profile_rejected`, `match_created` (one event per participant), `chat_opened` and
`message_sent`. Every seeded PostHog event carries `user_id`, `user_role`,
`is_test_user: false` and `is_synthetic_activity: true`; person properties include those
fields and `registration_date`. The main dashboard currently includes these synthetic
accounts, so use `is_synthetic_activity` to distinguish them from organic activity. A
repeated swipe with the same action sends no event, as in the app.

PostHog capture uses `POSTHOG_KEY`, falling back to `NEXT_PUBLIC_POSTHOG_KEY` when the
backend deployment shares the web app's project token.

## Daily returning activity

`tick` only creates new accounts; it does not bring earlier ones back. `activity` does
that: it signs existing managed accounts in again, records a couple of card views on the
opposite side of the feed and one `pass` / `save` on a card that has never been swiped.
It never sends an `Interested` swipe, so daily activity cannot create matches or hide
incoming likes. Each session also sends one backend `$pageview` to `/discover`, because
web analytics only sees sessions and background jobs never open the app UI. PostHog
builds a session only for events that carry a valid UUIDv7 `$session_id`, so the job
mints one per session.

Every managed account is recoverable without stored credentials:

- founder accounts: derived deterministically from the dataset row (matched by card name)
- investor accounts: derived deterministically from the persona display name (matched by card index) → `inv-<index>@<domain>`
- the orchestrator: `orchestrator@<domain>`

Accounts are spread over a fixed number of **buckets** by contiguous slices of the
email-sorted list. Each `/api/activity` invocation processes one bucket, so managed
accounts sign in across the day instead of all at once. Slices are capped by
`ACTIVITY_LIMIT` because Supabase allows roughly 30 sign-in requests per 5 minutes per IP.

Local runs:

```bash
npm run activity                    # the bucket for the current UTC hour
npm run activity -- --bucket=3      # a specific bucket
npm run activity -- --all           # every bucket, five minutes apart
```

`--all` waits five minutes between buckets by default so a backfill does not trip the auth
rate limit. Override with `--delay-ms=`; pass `--delay-ms=0` only when the account count is
small.

Founder cards are matched back to the dataset by name, so renaming a seeded card, deleting
its account or changing `SEED_PASSWORD_SECRET` makes that account unreachable for activity.

## Datasets

| File                        | Source                                                     | How to refresh                  |
| --------------------------- | ---------------------------------------------------------- | ------------------------------- |
| `data/nfactorial-2025.json` | nFactorial School projects page, 2025 cohort (63 projects) | `npm run extract`               |
| `data/real-startups.json`   | Hacker News "Show HN" posts, real but low-profile products | `node scripts/import-hn.mjs 24` |

Both use the same shape:

```json
{
  "id": "2025-0",
  "name": "SereneAI",
  "description": "…",
  "author": "…",
  "bio": "…",
  "website": "https://…",
  "github": "https://…",
  "demo": "https://…",
  "logo": "https://…",
  "cohort": "incubator"
}
```

`extract` downloads the public projects page, finds the JS bundle that holds the project
array, and writes a snapshot. Nothing is scraped at runtime.

nFactorial rows keep the logo published on the projects page. Rows with an empty `logo`
get an icon derived from their website at seed time: the GitHub owner avatar for GitHub
links, otherwise the site favicon. The icon URL is stored in `startups.logo_url`.

**Peerlist is not scraped.** `peerlist.io/startups` returns `403` to automated requests.
If you have a Peerlist list, export it into `data/real-startups.json` in the shape above;
the seeder picks it up with no code changes. Do not put credentials in this repo.

## Setup

Apply every migration in `supabase/migrations` in order before the first run. The service
depends on `0011_fix_swipe_matching.sql` (reciprocal matches only), `0012_fix_signup_role.sql`
(role on sign-up), `0013_likes_page.sql` (incoming likes), `0014_networking_matches.sql`
(founder ↔ founder and investor ↔ investor matches) and `0015_battle_live_likes.sql`.

```bash
cd backend
cp .env.example .env.local   # fill in the values
npm install
npm run plan                 # prints the first cards in the dataset; no network, no writes
npm run tick -- --limit=1    # one account, end to end
```

`SEED_PASSWORD_SECRET` is required and must stay stable: account passwords are derived from
it, so changing it locks you out of accounts created earlier.

While Supabase "Confirm email" is off no mail is sent. If you turn confirmation on,
synthesized addresses cannot be verified.

## Deploy on Vercel (Hobby)

Vercel Hobby allows one cron run per **job** per day, but a project may have up to 100 jobs
and each one can run at a different hour. `vercel.json` registers:

- `GET /api/tick` at `0 8 * * *` — seeds today's new accounts.
- `GET /api/activity` at `0 9 … 0 18 * * *` — ten jobs, one per bucket, so every managed
  account signs in again over the day.

1. Push this folder as its own repository, or import the repo and set **Root Directory** to
   `backend`.
2. Add the env vars from `.env.example` in Project Settings.
3. Deploy. Keep the number of `/api/activity` cron jobs equal to `ACTIVITY_BUCKETS`
   (ten by default). Hobby fires each job somewhere inside its scheduled hour, which is
   exactly the spread we need.
4. Set `CRON_SECRET`; Vercel sends it as `Authorization: Bearer …` and the handlers reject
   anything else.

Manual run:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://<project>.vercel.app/api/activity?bucket=3"
```

### Historical analytics simulation

`npm run simulate-history -- --dry-run` summarizes a deterministic 60-day BotFactory replay.
Run `npm run simulate-history` to send it to PostHog. It uses synthetic `bot:` identities and
sets `is_synthetic_activity: true`; it writes no Supabase rows or profile actions. PostHog's
historical-migration batch mode is used so events retain their simulated timestamps.

At full seed (~130 accounts) ten buckets hold ~13 accounts each, under `ACTIVITY_LIMIT=15`.
Raising the account count past `buckets × limit` needs more cron jobs (or a higher limit)
or the extra accounts are skipped that day.

## Safety notes

- Seeded accounts are **not** marked `is_test`, by request. They count as real users in
  Insights and in the funnel. If that stops being desirable, flip the flag in
  `src/events.ts` and set `is_test` when the profile is created.
- Supabase rate-limits sign-ups per IP. A large backfill in one run will hit it; the tick
  stops on a rate-limit error and resumes on the next run.
- The seeder is idempotent: cards are matched by name, accounts by email, and
  `owner_id` is unique, so re-running does not duplicate anything.
- Removing an account is `delete_my_account` from that account's session; cascades clean
  up its card, swipes, matches and messages.
