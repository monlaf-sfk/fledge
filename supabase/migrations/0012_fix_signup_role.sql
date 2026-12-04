-- Make the sign-up trigger tolerant and repair accounts it left behind.
--
-- Before this migration the trigger raised `Invalid role: null` and aborted the whole
-- auth.users insert whenever the sign-up did not carry `role` metadata. That breaks
-- users created from the Supabase dashboard and any future OAuth/provider flow, and it
-- can leave an auth user without a profile row.
--
-- 1. Normalise the role (trim + lowercase); fall back to `founder` instead of failing.
-- 2. Backfill profiles for auth users that have none.
-- 3. Align `profiles.role` with an existing card when the two disagree. Cardless
--    accounts keep the role they picked.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  requested_role text := lower(trim(coalesce(new.raw_user_meta_data ->> 'role', '')));
begin
  if requested_role not in ('founder', 'investor') then
    requested_role := 'founder';
  end if;

  insert into public.profiles (id, email, full_name, role, is_test)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
    requested_role::public.user_role,
    coalesce(new.email, '') like 'rassulkerimzhanov+%@gmail.com'
  );
  return new;
end;
$$;

-- Auth users created while the trigger was rejecting them have no profile and are stuck
-- on `/login?error=profile`. Give them one, using the same role rules as above.
insert into public.profiles (id, email, full_name, role, is_test)
select
  u.id,
  u.email,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1)),
  case lower(trim(coalesce(u.raw_user_meta_data ->> 'role', '')))
    when 'investor' then 'investor'::public.user_role
    else 'founder'::public.user_role
  end,
  u.email like 'rassulkerimzhanov+%@gmail.com'
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
  and u.email is not null;

-- A profile can disagree with the card its owner already saved (old data, or a role
-- changed in SQL). The card is the source of truth; only touch accounts that have
-- exactly one kind of card, so a half-finished onboarding is left alone.
update public.profiles p
set role = 'investor'
where p.role <> 'investor'
  and exists (select 1 from public.investor_profiles i where i.owner_id = p.id)
  and not exists (select 1 from public.startups s where s.owner_id = p.id);

update public.profiles p
set role = 'founder'
where p.role <> 'founder'
  and exists (select 1 from public.startups s where s.owner_id = p.id)
  and not exists (select 1 from public.investor_profiles i where i.owner_id = p.id);
