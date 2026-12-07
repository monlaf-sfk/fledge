# Fledge — landing page + auth

Live: <https://fledge-theta.vercel.app> · every push to `main` deploys automatically.

Next.js 15 (App Router) + Tailwind 4 + Supabase Auth. Users sign up as **founder** or **investor**;
the role is stored in `public.profiles` and cannot be changed by the client after sign-up.

## Run locally

1. Create a free project at <https://supabase.com>.
2. In Supabase → **SQL Editor**, run `supabase/migrations/0001_profiles.sql`.
3. Copy env and fill in values from Supabase → Project Settings → API:
   ```bash
   cp .env.example .env.local
   ```
4. In Supabase → Authentication → URL Configuration, set **Site URL** to `http://localhost:3000`
   and add `http://localhost:3000/auth/callback` (and the Vercel URL later) to **Redirect URLs**.
5. Start:
   ```bash
   npm install
   npm run dev
   ```

For quick demos you can turn off **Confirm email** (Authentication → Providers → Email);
then sign-up logs the user in immediately.

## Routes

| Route                       | What it does                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                         | Landing page. CTAs go to `/signup?role=founder` or `/signup?role=investor`                                                            |
| `/signup`                   | Role picker + name, email, password. Server-side validation                                                                           |
| `/login`                    | Email + password. Supports `?next=` (same-site paths only)                                                                            |
| `/auth/callback`            | Email confirmation link → session                                                                                                     |
| `/dashboard`                | Counters (Interested sent, Saved, Matches) and links                                                                                  |
| `/onboarding`               | 5-step role-specific wizard. Card fields are public; contacts and links are collected in the flow and unlock after a match            |
| `/discover`                 | Ranked feed with Pass / Save / Interested (keys ← ↓ →). Match pop-up on mutual interest                                               |
| `/saved`                    | Saved profiles, can still press Pass or Interested                                                                                    |
| `/swipes?direction=…`       | Profiles you swiped right (`interested`) or left (`pass`)                                                                             |
| `/matches`, `/matches/[id]` | Matches list, unlocked details, chat (polls every 5 s)                                                                                |
| `/battle`                   | Startup Battle: today's vote, live results, weekly leaderboard, previous winners                                                      |
| `/insights`                 | Team-only analytics dashboard (admins). Grant access: `update profiles set is_admin = true where email = '…';` in Supabase SQL Editor |

## Where things live

- `src/app/auth/actions.ts` — `signUp`, `signIn`, `signOut` server actions
- `src/lib/supabase/` — server client and session-refresh middleware
- `src/middleware.ts` — protects `/dashboard`, sends logged-in users away from `/login`, `/signup`
- `supabase/migrations/0001_profiles.sql` — `user_role` enum, `profiles` table, RLS, sign-up trigger

> The trigger reads `role` from sign-up metadata. `0012_fix_signup_role.sql` makes it
> tolerant: a missing or unrecognised role falls back to `founder` instead of aborting
> the user insert, and it backfills profiles for auth users that have none. Users created
> from the Supabase dashboard therefore get a founder profile; change the role in SQL if
> they should be investors.

## Product logic

- **Fit score** (`src/lib/scoring.ts`): industry 35 · stage 30 · geography 20 · ticket 15.
  Same-role feeds use `founderFit` / `investorFit` (shared industry, stage, geography and cheque).
- **Match**: DB trigger `handle_swipe` creates a match when both sides press Interested,
  whoever is second. It covers founder ↔ investor, founder ↔ founder and investor ↔ investor
  (`0013_networking_matches.sql`). Clients cannot insert matches; an advisory lock makes
  simultaneous reciprocal swipes safe.
- **Progressive disclosure**: `startups` / `investor_profiles` are readable by any signed-in user;
  `startup_private` / `investor_private` only by the owner or a matched party (RLS), including
  same-role matches.
- **Profile images** (`0010_profile_images.sql`): `profiles.avatar_url` plus `startups.logo_url` /
  `investor_profiles.logo_url`. Uploads go to the public `profile-images` bucket under the user's
  own folder; the browser resizes them before upload.
- **Demo profiles**: seeded by `0003_demo_profiles.sql`; delete the `is_demo = true` rows
  manually when you no longer need them. `0011_fix_swipe_matching.sql` makes a match require two
  real Interested swipes, so an ownerless demo card can never produce one.
- **Events** (`events` table): `signup_completed`, `profile_completed`, `card_viewed`,
  `card_action`, `match_created` (from the trigger), `message_sent`. `funnel_summary()` returns
  aggregate counts only.
- **Startup Battle** (`0009_startup_battle.sql`): all boundaries are UTC. Right swipes received
  on the previous complete UTC day nominate the top 2 startups for day D; if there is not enough
  data the window widens to 7 days, all time, then the two oldest startups. The displayed number
  is votes cast in that battle, not the swipe count. `cast_battle_vote()` enforces one vote per
  user per battle and blocks founders from voting for their own startup. A unique daily winner
  earns 1 weekly point (ties award none); the weekly leaderboard ranks by daily wins, then total
  votes. `ensure_startup_battle()` is idempotent and runs from the battle page plus the daily
  `/api/cron/battle` Vercel cron. Weekly winners are snapshotted in `weekly_winners`, so history
  survives startup deletion and each week resets. `0016_repair_battle_history.sql` rebuilds the
  derived standings/winners from persisted battles if an older finalization missed a win.

## PostHog (product analytics)

Set `NEXT_PUBLIC_POSTHOG_KEY` (project key, `phc_…`) in Vercel. Without it, analytics is a no-op.
Browser: pageviews, clicks, session replay (inputs masked), landing events. Server: the same events
as the `events` table (`signup_completed`, `onboarding_step`, `profile_completed`, `card_viewed`,
`card_action`, `match_created`, `message_sent`). Users are identified by id with `role` and
`is_test`; filter `is_test = true` out of insights. Events go through `/ingest` (see `next.config.ts`).

## Migrations

Apply new files in `supabase/migrations` **before** pushing code that uses them
(push to `main` deploys immediately):

```bash
supabase link --project-ref phkaexasrrbgqjxvizqn
supabase db push
```

## Deploy

Connected: every push to `main` on `monlaf-sfk/fledge` deploys to Vercel production.

`vercel.json` schedules two crons: `/api/keepalive` (06:00 UTC) and `/api/cron/battle`
(00:05 UTC, closes yesterday's battle and crowns the finished week). Both honour
`CRON_SECRET` when it is set, and Vercel sends it as a Bearer token automatically.
