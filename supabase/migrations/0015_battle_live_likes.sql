-- Live like totals for the battle page. Swipes are private to their actor (and the
-- target owner), so counts are exposed through a security definer function that
-- returns aggregates only, never who liked.

create or replace function public.startup_like_counts(p_ids uuid[])
returns table (startup_id uuid, likes bigint)
language sql stable security definer set search_path = ''
as $$
  select w.startup_id, count(*)::bigint as likes
  from public.swipes w
  where w.action = 'interested'
    and w.startup_id = any(p_ids)
  group by w.startup_id;
$$;

revoke all on function public.startup_like_counts(uuid[]) from public, anon;
grant execute on function public.startup_like_counts(uuid[]) to authenticated;
