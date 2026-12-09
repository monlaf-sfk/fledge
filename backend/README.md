# Fledge backend

Seeds a Fledge Supabase project with startup cards and simulates product usage so the
feed, matches, chat and PostHog dashboards are not empty.

Runs on the **anon key only**. Every account is a normal user: sign-up through the Auth API,
then writes through RLS exactly like the web app. No service-role key, nothing that
bypasses row-level security.

## What a run does

`tick` (one Vercel cron invocation) creates a few accounts and their history:

1. Logs in (or creates) the `orchestrator@<domain>` investor account.
2. Reads the public card tables to see which projects are already seeded.
3. Creates an investor account when the founder/investor ratio drops below 3:1.
4. Creates `SEED_DAILY_COUNT` founder accounts, each with a startup card built from the dataset.
5. Simulates browsing: `card_viewed` for a few investor and founder cards.
6. Founder ↔ investor: the founder and the orchestrator press Interested on each other;
   the database trigger creates the match.
7. Founder ↔ founder: the new founder and an earlier seeded founder press Interested on each
   other's cards.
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
`message_sent`. Every PostHog event carries `user_id`, `user_role`, `is_test_user: false` and
keeps the person properties `user_role`, `is_test_user` and `registration_date` current, so
accounts show up on the dashboard like real users. A repeated swipe with the same action sends
no event, as in the app.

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

Apply every migration in `supabase/migrations` in order before the first run. The factory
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

`SEED_PASSWORD_SECRET` is required and must stay stable: account passwords are derived from it,
so changing it locks you out of accounts created earlier.

`SEED_EMAIL_DOMAIN` defaults to `seed.example.com`. While Supabase "Confirm email" is off
no mail is sent. If you turn confirmation on, these addresses cannot be verified.

## Deploy on Vercel (Hobby)

Vercel Hobby allows **one cron run per day**, at some point inside the scheduled hour. That
is exactly the "a couple of accounts per day" cadence.

1. Push this folder as its own repository, or import the repo and set **Root Directory** to
   `backend`.
2. Add the env vars from `.env.example` in Project Settings.
3. Deploy. `vercel.json` registers `GET /api/tick` at `0 9 * * *` (UTC).
4. Set `CRON_SECRET`; Vercel sends it as `Authorization: Bearer …` and the handler rejects
   anything else.

Manual run:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<project>.vercel.app/api/tick
```

## Safety notes

- Seeded accounts are **not** marked `is_test`, by request. They count as real users in Insights and
  in the funnel. If that stops being desirable, flip the flag in `src/events.ts` and set
  `is_test` when the profile is created.
- Supabase rate-limits sign-ups per IP. A large backfill in one run will hit it; the tick
  stops on a rate-limit error and resumes on the next run.
- The seeder is idempotent: cards are matched by name, accounts by email, and
  `owner_id` is unique, so re-running does not duplicate anything.
- Removing an account is `delete_my_account` from that account's session; cascades clean up its card,
  swipes, matches and messages.
