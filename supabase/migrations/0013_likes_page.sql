-- Allow each account to read interested swipes aimed at its own public card.
-- This is required for the Likes page. Existing swipes stay private to their actors
-- except for the single target card owner.

create policy swipes_read_incoming on public.swipes
  for select to authenticated
  using (
    (startup_id is not null and exists (
      select 1 from public.startups s
      where s.id = startup_id and s.owner_id = auth.uid()
    ))
    or
    (investor_id is not null and exists (
      select 1 from public.investor_profiles i
      where i.id = investor_id and i.owner_id = auth.uid()
    ))
  );
