-- Three-direction networking: founder ↔ founder, founder ↔ investor, investor ↔ investor.
--
-- The existing founder ↔ investor match rows are left untouched: they keep their ids,
-- columns and relationships. Same-role matches live in the same `matches` table so chat,
-- RLS and the analytics functions keep one source of truth. A match still requires two
-- real, reciprocal Interested swipes; demo cards can never create a match (see 0011).

-- ---------------------------------------------------------------- match direction
do $$ begin
  create type public.match_kind as enum ('founder_investor', 'founder_founder', 'investor_investor');
exception
  when duplicate_object then null;
end $$;

alter table public.matches
  add column if not exists kind public.match_kind not null default 'founder_investor',
  add column if not exists founder_a_id uuid references public.startups (id) on delete cascade,
  add column if not exists founder_b_id uuid references public.startups (id) on delete cascade,
  add column if not exists investor_a_id uuid references public.investor_profiles (id) on delete cascade,
  add column if not exists investor_b_id uuid references public.investor_profiles (id) on delete cascade;

-- Existing founder ↔ investor rows stay non-null; only same-role rows leave these null.
alter table public.matches alter column startup_id drop not null;
alter table public.matches alter column investor_id drop not null;

-- Each row is exactly one direction. Same-role pairs are stored in a canonical order so
-- the unique constraints below also prevent duplicate matches from either swipe order.
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_direction_shape' and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches add constraint matches_direction_shape check (
      (kind = 'founder_investor'
        and startup_id is not null and investor_id is not null
        and founder_a_id is null and founder_b_id is null
        and investor_a_id is null and investor_b_id is null)
      or
      (kind = 'founder_founder'
        and startup_id is null and investor_id is null
        and founder_a_id is not null and founder_b_id is not null and founder_a_id < founder_b_id
        and investor_a_id is null and investor_b_id is null)
      or
      (kind = 'investor_investor'
        and startup_id is null and investor_id is null
        and founder_a_id is null and founder_b_id is null
        and investor_a_id is not null and investor_b_id is not null and investor_a_id < investor_b_id)
    );
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_founder_pair_key' and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches add constraint matches_founder_pair_key unique (founder_a_id, founder_b_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_investor_pair_key' and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches add constraint matches_investor_pair_key unique (investor_a_id, investor_b_id);
  end if;
end $$;

create index if not exists matches_kind_created_idx on public.matches (kind, created_at desc);
create index if not exists matches_investor_id_idx on public.matches (investor_id) where investor_id is not null;
create index if not exists matches_founder_a_idx on public.matches (founder_a_id) where founder_a_id is not null;
create index if not exists matches_founder_b_idx on public.matches (founder_b_id) where founder_b_id is not null;
create index if not exists matches_investor_a_idx on public.matches (investor_a_id) where investor_a_id is not null;
create index if not exists matches_investor_b_idx on public.matches (investor_b_id) where investor_b_id is not null;

-- ------------------------------------------------------- private data access helpers
-- A founder may read another founder's private startup data only after a founder ↔ founder
-- match. The existing founder ↔ investor branch is unchanged.
create or replace function public.is_matched_with_startup(p_startup_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    join public.investor_profiles i on i.id = m.investor_id
    where m.startup_id = p_startup_id and i.owner_id = auth.uid()
  ) or exists (
    select 1
    from public.matches m
    where m.kind = 'founder_founder'
      and (
        (m.founder_a_id = p_startup_id and exists (
          select 1 from public.startups s where s.id = m.founder_b_id and s.owner_id = auth.uid()
        ))
        or
        (m.founder_b_id = p_startup_id and exists (
          select 1 from public.startups s where s.id = m.founder_a_id and s.owner_id = auth.uid()
        ))
      )
  );
$$;

-- An investor may read another investor's private profile data only after an
-- investor ↔ investor match. The existing founder ↔ investor branch is unchanged.
create or replace function public.is_matched_with_investor(p_investor_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    join public.startups s on s.id = m.startup_id
    where m.investor_id = p_investor_id and s.owner_id = auth.uid()
  ) or exists (
    select 1
    from public.matches m
    where m.kind = 'investor_investor'
      and (
        (m.investor_a_id = p_investor_id and exists (
          select 1 from public.investor_profiles i where i.id = m.investor_b_id and i.owner_id = auth.uid()
        ))
        or
        (m.investor_b_id = p_investor_id and exists (
          select 1 from public.investor_profiles i where i.id = m.investor_a_id and i.owner_id = auth.uid()
        ))
      )
  );
$$;

-- Is the current user a party of this match, whatever its direction? Security definer
-- avoids RLS recursion when the same helper is used by matches/messages policies.
create or replace function public.is_match_member(p_match_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    where m.id = p_match_id
      and (
        exists (select 1 from public.startups s where s.id = m.startup_id and s.owner_id = auth.uid())
        or exists (select 1 from public.investor_profiles i where i.id = m.investor_id and i.owner_id = auth.uid())
        or exists (select 1 from public.startups s where s.id = m.founder_a_id and s.owner_id = auth.uid())
        or exists (select 1 from public.startups s where s.id = m.founder_b_id and s.owner_id = auth.uid())
        or exists (select 1 from public.investor_profiles i where i.id = m.investor_a_id and i.owner_id = auth.uid())
        or exists (select 1 from public.investor_profiles i where i.id = m.investor_b_id and i.owner_id = auth.uid())
      )
  );
$$;

-- ------------------------------------------------------------------------ RLS
-- Matches: same policy for every direction; only actual participants can read a row.
drop policy if exists matches_read on public.matches;
create policy matches_read on public.matches for select to authenticated
  using (public.is_match_member(id));

-- Messages: only participants of the match can read or write its conversation.
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated
  using (public.is_match_member(match_id));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_match_member(match_id));

-- Swipes: any role can swipe either kind of card, but never their own card. This keeps
-- the existing founder → investor and investor → startup paths and adds the same-role ones.
drop policy if exists swipes_insert on public.swipes;
create policy swipes_insert on public.swipes for insert to authenticated
  with check (
    actor_id = auth.uid()
    and (startup_id is null or not exists (
      select 1 from public.startups s where s.id = startup_id and s.owner_id = auth.uid()
    ))
    and (investor_id is null or not exists (
      select 1 from public.investor_profiles i where i.id = investor_id and i.owner_id = auth.uid()
    ))
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('founder', 'investor')
    )
  );

drop policy if exists swipes_update on public.swipes;
create policy swipes_update on public.swipes for update to authenticated
  using (actor_id = auth.uid())
  with check (
    actor_id = auth.uid()
    and (startup_id is null or not exists (
      select 1 from public.startups s where s.id = startup_id and s.owner_id = auth.uid()
    ))
    and (investor_id is null or not exists (
      select 1 from public.investor_profiles i where i.id = investor_id and i.owner_id = auth.uid()
    ))
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('founder', 'investor')
    )
  );

-- ------------------------------------------------------------------- match trigger
-- Runs after every Interested swipe. Order-independent: whoever is second creates the
-- match. The advisory lock serialises reciprocal triggers for the same pair so two
-- simultaneous swipes cannot both miss each other's uncommitted row. Unique constraints
-- remain the final guard against duplicate matches.
create or replace function public.handle_swipe()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor_role  public.user_role;
  v_kind        public.match_kind;
  v_startup_id  uuid;
  v_investor_id uuid;
  v_other_owner uuid;
  v_demo        boolean := false;
  v_match_id    uuid;
  v_founder_a   uuid;
  v_founder_b   uuid;
  v_investor_a  uuid;
  v_investor_b  uuid;
  v_tmp         uuid;
  v_pair_key    text;
begin
  if new.action <> 'interested' then
    return new;
  end if;

  select p.role into v_actor_role from public.profiles p where p.id = new.actor_id;
  if v_actor_role is null then
    return new;
  end if;

  if new.investor_id is not null then
    if v_actor_role = 'founder' then
      -- Existing direction: founder liked an investor.
      select s.id into v_startup_id from public.startups s where s.owner_id = new.actor_id;
      v_investor_id := new.investor_id;
      select i.owner_id, i.is_demo into v_other_owner, v_demo
        from public.investor_profiles i where i.id = v_investor_id;

      if v_startup_id is null or v_other_owner is null then
        return new;
      end if;

      v_kind := 'founder_investor';
      v_pair_key := 'fi:' || v_startup_id::text || ':' || v_investor_id::text;
      perform pg_advisory_xact_lock(hashtextextended(v_pair_key, 0));

      if not exists (
        select 1 from public.swipes w
        where w.actor_id = v_other_owner and w.startup_id = v_startup_id and w.action = 'interested'
      ) then
        return new;
      end if;
    else
      -- New direction: investor liked another investor.
      select i.id into v_investor_a from public.investor_profiles i where i.owner_id = new.actor_id;
      v_investor_b := new.investor_id;
      select i.owner_id, i.is_demo into v_other_owner, v_demo
        from public.investor_profiles i where i.id = v_investor_b;

      if v_investor_a is null or v_other_owner is null or v_investor_a = v_investor_b then
        return new;
      end if;

      v_kind := 'investor_investor';
      v_pair_key := 'ii:' || least(v_investor_a, v_investor_b)::text || ':' || greatest(v_investor_a, v_investor_b)::text;
      perform pg_advisory_xact_lock(hashtextextended(v_pair_key, 0));

      if not exists (
        select 1 from public.swipes w
        where w.actor_id = v_other_owner and w.investor_id = v_investor_a and w.action = 'interested'
      ) then
        return new;
      end if;
    end if;
  else
    if v_actor_role = 'investor' then
      -- Existing direction: investor liked a startup.
      select i.id into v_investor_id from public.investor_profiles i where i.owner_id = new.actor_id;
      v_startup_id := new.startup_id;
      select s.owner_id, s.is_demo into v_other_owner, v_demo
        from public.startups s where s.id = v_startup_id;

      if v_investor_id is null or v_other_owner is null then
        return new;
      end if;

      v_kind := 'founder_investor';
      v_pair_key := 'fi:' || v_startup_id::text || ':' || v_investor_id::text;
      perform pg_advisory_xact_lock(hashtextextended(v_pair_key, 0));

      if not exists (
        select 1 from public.swipes w
        where w.actor_id = v_other_owner and w.investor_id = v_investor_id and w.action = 'interested'
      ) then
        return new;
      end if;
    else
      -- New direction: founder liked another founder's startup.
      select s.id into v_founder_a from public.startups s where s.owner_id = new.actor_id;
      v_founder_b := new.startup_id;
      select s.owner_id, s.is_demo into v_other_owner, v_demo
        from public.startups s where s.id = v_founder_b;

      if v_founder_a is null or v_other_owner is null or v_founder_a = v_founder_b then
        return new;
      end if;

      v_kind := 'founder_founder';
      v_pair_key := 'ff:' || least(v_founder_a, v_founder_b)::text || ':' || greatest(v_founder_a, v_founder_b)::text;
      perform pg_advisory_xact_lock(hashtextextended(v_pair_key, 0));

      if not exists (
        select 1 from public.swipes w
        where w.actor_id = v_other_owner and w.startup_id = v_founder_a and w.action = 'interested'
      ) then
        return new;
      end if;
    end if;
  end if;

  if v_kind = 'founder_investor' then
    insert into public.matches (startup_id, investor_id, kind, is_demo)
    values (v_startup_id, v_investor_id, v_kind, coalesce(v_demo, false))
    on conflict (startup_id, investor_id) do nothing
    returning id into v_match_id;
  elsif v_kind = 'founder_founder' then
    if v_founder_b < v_founder_a then
      v_tmp := v_founder_a;
      v_founder_a := v_founder_b;
      v_founder_b := v_tmp;
    end if;
    insert into public.matches (founder_a_id, founder_b_id, kind, is_demo)
    values (v_founder_a, v_founder_b, v_kind, coalesce(v_demo, false))
    on conflict (founder_a_id, founder_b_id) do nothing
    returning id into v_match_id;
  else
    if v_investor_b < v_investor_a then
      v_tmp := v_investor_a;
      v_investor_a := v_investor_b;
      v_investor_b := v_tmp;
    end if;
    insert into public.matches (investor_a_id, investor_b_id, kind, is_demo)
    values (v_investor_a, v_investor_b, v_kind, coalesce(v_demo, false))
    on conflict (investor_a_id, investor_b_id) do nothing
    returning id into v_match_id;
  end if;

  if v_match_id is not null then
    insert into public.events (user_id, name, props)
    values (new.actor_id, 'match_created',
            jsonb_build_object('match_id', v_match_id, 'is_demo', coalesce(v_demo, false), 'kind', v_kind));
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------------- analytics
-- Same aggregate contract as before, but real_matches now includes all three directions.
-- Test accounts and demo matches stay excluded.
create or replace function public.analytics_overview_unchecked()
returns jsonb
language sql stable security definer set search_path = ''
as $$
with
real_users as (select id, role, created_at from public.profiles where not is_test),
ev as (
  select e.* from public.events e
  where e.user_id is null or e.user_id in (select id from real_users)
),
own_cards as (
  select s.id card_id, s.owner_id, 'founder'::text role from public.startups s where s.owner_id in (select id from real_users)
  union all
  select i.id, i.owner_id, 'investor' from public.investor_profiles i where i.owner_id in (select id from real_users)
),
real_matches as (
  select m.id, m.created_at, s.owner_id as user_a, i.owner_id as user_b
  from public.matches m
  join public.startups s on s.id = m.startup_id
  join public.investor_profiles i on i.id = m.investor_id
  where not m.is_demo
    and s.owner_id in (select id from real_users)
    and i.owner_id in (select id from real_users)
  union all
  select m.id, m.created_at, sa.owner_id, sb.owner_id
  from public.matches m
  join public.startups sa on sa.id = m.founder_a_id
  join public.startups sb on sb.id = m.founder_b_id
  where not m.is_demo
    and sa.owner_id in (select id from real_users)
    and sb.owner_id in (select id from real_users)
  union all
  select m.id, m.created_at, ia.owner_id, ib.owner_id
  from public.matches m
  join public.investor_profiles ia on ia.id = m.investor_a_id
  join public.investor_profiles ib on ib.id = m.investor_b_id
  where not m.is_demo
    and ia.owner_id in (select id from real_users)
    and ib.owner_id in (select id from real_users)
),
connections as (
  select rm.* from real_matches rm
  where exists (select 1 from public.messages x where x.match_id = rm.id and x.sender_id = rm.user_a)
    and exists (select 1 from public.messages x where x.match_id = rm.id and x.sender_id = rm.user_b)
),
matched_users as (
  select user_a u, min(created_at) at from real_matches group by 1
  union all
  select user_b, min(created_at) from real_matches group by 1
),
connected_users as (
  select user_a u from connections union select user_b from connections
),
swipes_real as (
  select w.*, p.role from public.swipes w join real_users p on p.id = w.actor_id
),
per_user as (
  select
    p.id, p.role::text role,
    exists (select 1 from own_cards c where c.owner_id = p.id) profile_done,
    exists (select 1 from ev where ev.user_id = p.id and ev.name = 'card_viewed') viewed,
    exists (select 1 from swipes_real w where w.actor_id = p.id and w.action = 'interested') interested,
    exists (select 1 from matched_users m where m.u = p.id) matched,
    exists (select 1 from connected_users c where c.u = p.id) connected
  from real_users p
),
actions as (
  select (props->>'score')::int score, props->>'action' action
  from ev where name = 'card_action' and props ? 'score'
),
days as (
  select generate_series(current_date - 13, current_date, interval '1 day')::date d
)
select jsonb_build_object(
  'generated_at', now(),
  'top_funnel', jsonb_build_object(
    'visitors',      (select count(distinct anon_id) from ev where name = 'landing_viewed'),
    'signup_viewed', (select count(distinct anon_id) from ev where name = 'signup_viewed'),
    'signups_tracked', (select count(*) from ev where name = 'signup_completed')
  ),
  'funnel', (
    select jsonb_agg(jsonb_build_object('role', r, 'signed_up', a, 'profile', b, 'viewed', c,
                                        'interested', d, 'matched', e, 'connected', f))
    from (
      select coalesce(role, 'all') r,
             count(*) a,
             count(*) filter (where profile_done) b,
             count(*) filter (where viewed) c,
             count(*) filter (where interested) d,
             count(*) filter (where matched) e,
             count(*) filter (where connected) f
      from per_user group by grouping sets ((), (role))
    ) t
  ),
  'kpi', jsonb_build_object(
    'card_actions',      (select count(*) from actions),
    'interested_actions',(select count(*) from actions where action = 'interested'),
    'real_interested_pairs', (
      select count(*) from swipes_real w
      left join public.startups s on s.id = w.startup_id
      left join public.investor_profiles i on i.id = w.investor_id
      where w.action = 'interested' and not coalesce(s.is_demo, i.is_demo, false)),
    'real_matches',  (select count(*) from real_matches),
    'connections',   (select count(*) from connections),
    'median_hours_to_match', (
      select round(extract(epoch from percentile_cont(0.5) within group (order by m.at - p.created_at)) / 3600.0, 1)
      from matched_users m join real_users p on p.id = m.u),
    'active_7d', (select count(distinct user_id) from ev where user_id is not null and created_at > now() - interval '7 days'),
    'returning_users', (
      select count(*) from (
        select user_id from ev where user_id is not null
        group by user_id having count(distinct created_at::date) >= 2) x)
  ),
  'fit_buckets', (
    select jsonb_agg(jsonb_build_object('bucket', b, 'actions', n, 'interested', i) order by b)
    from (
      select least(score / 25, 3) * 25 b, count(*) n, count(*) filter (where action = 'interested') i
      from actions group by 1
    ) t
  ),
  'action_mix', (
    select jsonb_agg(jsonb_build_object('role', role, 'pass', p, 'save', s, 'interested', i))
    from (
      select role::text, count(*) filter (where action = 'pass') p,
             count(*) filter (where action = 'save') s,
             count(*) filter (where action = 'interested') i
      from swipes_real group by role
    ) t
  ),
  'daily', (
    select jsonb_agg(jsonb_build_object(
      'day', d,
      'active', (select count(distinct coalesce(user_id::text, anon_id)) from ev where created_at::date = d),
      'signups', (select count(*) from real_users where created_at::date = d),
      'matches', (select count(*) from real_matches where created_at::date = d)
    ) order by d)
    from days
  )
);
$$;

-- Grants on analytics_overview_unchecked were already revoked in 0006; CREATE OR REPLACE
-- keeps that state. The admin-checked wrapper public.analytics_overview() is unchanged.
