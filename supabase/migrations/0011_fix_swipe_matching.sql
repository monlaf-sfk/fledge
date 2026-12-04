-- A match must come from two real Interested swipes.
--
-- The original trigger treated `demo_auto_interest` as an instant reciprocal like, so the
-- first Interested swipe on a demo card created a phantom match (`is_demo = true`) on a
-- brand-new account. Demo cards have no owner, so they can never produce a real reciprocal
-- swipe once the shortcut is gone.
--
-- Function replacement only: existing rows, including old demo matches, are untouched.
-- Delete the `is_demo = true` cards when you no longer need the demo data; their matches
-- and swipes cascade with them.

create or replace function public.handle_swipe()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_startup_id  uuid;
  v_investor_id uuid;
  v_other_owner uuid;
  v_demo        boolean := false;
  v_match_id    uuid;
begin
  if new.action <> 'interested' then
    return new;
  end if;

  if new.investor_id is not null then
    -- founder liked an investor
    select s.id into v_startup_id from public.startups s where s.owner_id = new.actor_id;
    v_investor_id := new.investor_id;
    select i.owner_id, i.is_demo into v_other_owner, v_demo
      from public.investor_profiles i where i.id = v_investor_id;

    if v_startup_id is null or v_other_owner is null then
      return new;
    end if;
    if not exists (
      select 1 from public.swipes w
      where w.actor_id = v_other_owner and w.startup_id = v_startup_id and w.action = 'interested'
    ) then
      return new;
    end if;
  else
    -- investor liked a startup
    select i.id into v_investor_id from public.investor_profiles i where i.owner_id = new.actor_id;
    v_startup_id := new.startup_id;
    select s.owner_id, s.is_demo into v_other_owner, v_demo
      from public.startups s where s.id = v_startup_id;

    if v_investor_id is null or v_other_owner is null then
      return new;
    end if;
    if not exists (
      select 1 from public.swipes w
      where w.actor_id = v_other_owner and w.investor_id = v_investor_id and w.action = 'interested'
    ) then
      return new;
    end if;
  end if;

  insert into public.matches (startup_id, investor_id, is_demo)
  values (v_startup_id, v_investor_id, coalesce(v_demo, false))
  on conflict (startup_id, investor_id) do nothing
  returning id into v_match_id;

  if v_match_id is not null then
    insert into public.events (user_id, name, props)
    values (new.actor_id, 'match_created',
            jsonb_build_object('match_id', v_match_id, 'is_demo', coalesce(v_demo, false)));
  end if;

  return new;
end;
$$;
